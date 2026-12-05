"""Proceeding documents (PDF or pasted text) -> a draft facts record for the user to confirm.

The research system drafted records from High Court judgments with the same model and the same schema
(prefill step); here the input is the taxpayer's own papers: the show cause notice with its DRC-01 summary,
the reply, hearing notices and the demand order with its DRC-07 summary. Every quote the model returns is
checked against the text; a fact whose quote is not found is flagged for the user to check.
"""
import io
import json
import re
from functools import lru_cache

from pypdf import PdfReader

from app.schemas import DATA
from engine.common.llm import complete

MAX_CHARS = 60_000  # about 15k tokens: a long notice, reply and order fit comfortably

PROMPT = """You are reading the documents of an Indian GST demand proceeding, supplied by the taxpayer: the show
cause notice (with its Form GST DRC-01 summary), the taxpayer's reply, hearing notices, letters, and the
demand order (with its Form GST DRC-07 summary) if one has been passed. Not every document may be present.
The text is given paragraph by paragraph; the number in [brackets] is the paragraph number to report as "para".
In the JSON schema below, "judgment" means these documents.

Rules:
- Never guess. If the documents do not state something, use null (or leave a list empty).
- Every quote must be copied exactly, word for word, from ONE paragraph, and kept short (one sentence or
  less). Do not correct or reword the text.
- Write dates as YYYY-MM-DD whatever format the documents use. Financial years as "2018-19"; convert a
  tax period to financial years (April to March), e.g. "April 2018 to March 2021" -> ["2018-19", "2019-20", "2020-21"].

Task: extract the facts of the proceeding.
- provision: "73" or "74", the section under which the notice was issued.
- notices: one entry per show cause notice, usually one.
  hearing_date_given: false if the notice or DRC-01 gives the hearing date as NA, blank or not fixed; true if a date is given.
  signed: true if the notice shows a signature or says it is digitally signed; false if the signature space is
  blank or it says unsigned; null if the documents do not show the signature part.
  summary_only: null (the taxpayer is asked separately), unless the documents themselves say no detailed notice was issued.
  service_mode: only if the documents say how the notice was served (portal, email, post, hand delivery).
- order: the demand order, if present (date, signed, service_mode); all null if there is no order.
- events: every step in date order: scn_issued (the notice date), reply_filed (date the reply was filed),
  hearing_scheduled (each hearing date fixed), adjournment_requested (the day the request was made),
  hearing_adjourned, hearing_attended, order_passed (the order date), recovery_or_attachment, and others.
- document_contents: what the documents SAY that bears on procedure: scn_ground (what the notice alleges or
  demands, including amounts of tax and penalty), fraud_allegation (an allegation of fraud, wilful
  misstatement or suppression), reply_point (an argument in the reply), order_reasoning (what the order
  says when deciding, including amounts confirmed). Quote the document's own words.

DOCUMENTS:
{documents}"""


@lru_cache(maxsize=1)
def schema() -> dict:
    """The research facts schema, reworded from 'judgment' to 'documents'."""
    text = (DATA / "facts.schema.json").read_text(encoding="utf-8")
    return json.loads(text.replace("the judgment's paragraph number", "the paragraph number"))


def pdf_text(data: bytes) -> str:
    reader = PdfReader(io.BytesIO(data))
    return "\n\n".join(page.extract_text() or "" for page in reader.pages)


def split_long(block: str, size: int = 600) -> list[str]:
    """Keep short blocks whole; cut long ones into sentence groups of about `size` characters."""
    if len(block) <= 900:
        return [block]
    pieces, cur = [], ""
    for sentence in re.split(r"(?<=[.;:])\s+", block):
        if cur and len(cur) + len(sentence) > size:
            pieces.append(cur)
            cur = ""
        cur = f"{cur} {sentence}".strip()
    return pieces + [cur] if cur else pieces


def paragraphs(docs: list[tuple[str, str]]) -> list[dict]:
    """Split each document at blank lines; very long blocks (PDFs often lose blank lines) at sentence ends."""
    out = []
    for name, text in docs:
        for block in re.split(r"\n\s*\n", text):
            block = re.sub(r"\s+", " ", block).strip()
            for piece in split_long(block):
                if len(piece.strip()) >= 3:
                    out.append({"n": len(out) + 1, "doc": name, "text": piece.strip()})
    return out


def norm(s: str) -> str:
    s = s.translate(str.maketrans({c: "'" for c in "‘’“”\"`"} | {c: "-" for c in "–—"}))
    return re.sub(r"\s+", " ", s).strip().lower()


def unverified_quotes(record: dict, paras: list[dict]) -> list[str]:
    """Paths of facts whose quote does not appear in the documents."""
    text = norm(" ".join(p["text"] for p in paras))
    bad = []

    def walk(node, path):
        if isinstance(node, dict):
            q = node.get("quote")
            if isinstance(q, str) and q.strip() and norm(q) not in text:
                bad.append(path)
            for k, v in node.items():
                walk(v, f"{path}.{k}" if path else k)
        elif isinstance(node, list):
            for i, v in enumerate(node):
                walk(v, f"{path}.{i}")

    walk(record, "")
    return bad


def suggested_view(record: dict) -> str:
    order_date = (record.get("order") or {}).get("date") or {}
    has_order = order_date.get("value") or any(e.get("type") == "order_passed" for e in record.get("events") or [])
    return "full_record" if has_order else "notice_only"


def extract(docs: list[tuple[str, str]], backend: str, model: str | None) -> dict:
    paras = paragraphs(docs)
    numbered = "\n\n".join(f"[{p['n']}] {p['text']}" for p in paras)
    if len(numbered) > MAX_CHARS:
        raise ValueError(f"The documents are too long ({len(numbered):,} characters; the limit is {MAX_CHARS:,}). "
                         "Leave out annexures and long tables.")
    msg = PROMPT.format(documents=numbered)
    out = None
    for temperature in (0.0, 0.4):  # a second, slightly varied try if both strict attempts were invalid
        out = complete(backend, [{"role": "user", "content": msg}], json_schema=schema(), max_tokens=8192,
                       model=model, temperature=temperature, tag="extract")
        if out["json"] is not None:
            break
    if out["json"] is None:
        raise RuntimeError(f"extraction failed: {out.get('error')}")
    record = {"schema_version": "0.1", **out["json"]}
    return {"record": record, "paragraphs": paras, "unverified": unverified_quotes(out["json"], paras),
            "view": suggested_view(record),
            "usage": {k: out[k] for k in ("tokens_in", "tokens_out", "seconds")}, "cached": bool(out.get("cached")),
            "model": out["model"]}
