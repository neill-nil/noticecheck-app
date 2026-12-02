"""caselaw_search: paragraph-level BM25 over High Court judgment paragraphs (precedent split only).

The paragraphs come pre-built from the research repository (CC-BY-4.0 eCourts judgments, cleaned and split
into paragraphs). Evaluation cases were removed before copying, so they can never be returned.
"""
import gzip
import json
from functools import lru_cache
from pathlib import Path

from engine.tools.bm25 import BM25

CACHE = Path(__file__).resolve().parents[2] / "data" / "caselaw_paragraphs.jsonl.gz"
# Built in the research repo from the precedent split only; dev, test, held-out and fresh cases were removed
# before copying, so the search can never return a case the system is evaluated on.


@lru_cache(maxsize=1)
def _index():
    with gzip.open(CACHE, "rt", encoding="utf-8") as f:
        paras = [json.loads(l) for l in f]
    return paras, BM25([p["text"] for p in paras])


def caselaw_search(query: str, k: int = 5) -> dict:
    if not query or not query.strip():
        return {"ok": False, "error": "empty query"}
    if not isinstance(k, int) or not 1 <= k <= 20:
        return {"ok": False, "error": "k must be an integer from 1 to 20"}
    paras, index = _index()
    hits = []
    for i, score in index.search(query, k * 3):
        p = paras[i]
        hits.append({**p, "text": p["text"][:1200], "score": round(score, 3)})
        if len(hits) == k:
            break
    return {"ok": True, "result": hits}

