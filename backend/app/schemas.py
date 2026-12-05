"""Request and response shapes for the API.

Pydantic models do three jobs at once: they validate incoming JSON (a bad request gets a 422 with the exact
field that is wrong), they convert types (an ISO string becomes a date), and FastAPI turns them into the
OpenAPI schema shown at /docs.
"""
import json
from datetime import date
from functools import lru_cache
from pathlib import Path
from typing import Literal

import jsonschema
from pydantic import BaseModel, Field, field_validator

DATA = Path(__file__).resolve().parents[1] / "data"

Verdict = Literal["defect", "no_defect", "cant_tell", "contested"]
View = Literal["full_record", "notice_only"]


@lru_cache(maxsize=1)
def facts_schema() -> dict:
    return json.loads((DATA / "facts.schema.json").read_text(encoding="utf-8"))


class CheckRequest(BaseModel):
    record: dict = Field(description="The proceeding's facts in the NoticeCheck record format (schema 0.1).")
    view: View = Field("full_record", description="notice_only: only the notice has been received so far.")
    as_of_date: date | None = Field(None, description="The date the check is made for; defaults to today.")

    @field_validator("record")
    @classmethod
    def record_matches_schema(cls, record: dict) -> dict:
        facts = {k: v for k, v in record.items() if k in facts_schema()["properties"]}
        try:
            jsonschema.validate(facts, facts_schema())
        except jsonschema.ValidationError as e:
            where = "/".join(str(p) for p in e.absolute_path) or "record"
            raise ValueError(f"{where}: {e.message}") from None
        return record


class Evidence(BaseModel):
    source: Literal["record", "statute", "caselaw"]
    ref: str | None = None
    quote: str


class Finding(BaseModel):
    type: str
    verdict: Verdict
    provision: str | None = None
    evidence: list[Evidence] = []
    missing_facts: list[str] = []
    confidence: float | None = None
    note: str | None = None


class Handoff(BaseModel):
    escalate: bool
    reasons: list[str]


class Usage(BaseModel):
    calls: int
    cached_calls: int = 0
    tokens_in: int
    tokens_out: int
    seconds: float


class CheckResult(BaseModel):
    id: str
    view: View | None
    findings: list[Finding]
    handoff: Handoff
    missing_facts_asked: list = []
    usage: Usage
    model: str
