"""API tests with a fake model, so they run offline, free and in CI."""
import json

import pytest
from fastapi.testclient import TestClient

import engine.noticecheck.pipeline as pipeline
from app.main import DEMO, app


def fake_complete(backend, messages, json_schema=None, **kw):
    """Plans no tool calls and gives no model findings (those become can't tell); rule cards still run."""
    props = (json_schema or {}).get("properties", {})
    answer = {"tool_calls": [], "missing_facts": []} if "tool_calls" in props else {"findings": []}
    return {"text": json.dumps(answer), "json": answer, "tokens_in": 10, "tokens_out": 5, "seconds": 0.01,
            "model": "fake", "cached": False}


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setattr(pipeline, "complete", fake_complete)
    with TestClient(app) as c:
        yield c


def demo_request():
    case = next(iter(DEMO.values()))
    inp = case["inputs"]["full_record"]
    return {"record": inp["record"], "view": "full_record", "as_of_date": inp["as_of_date"]}


def test_health(client):
    assert client.get("/api/health").json() == {"ok": True}


def test_demo_gallery(client):
    cases = client.get("/api/demo").json()
    assert len(cases) == len(DEMO) and all(c["court_found"] for c in cases)
    assert client.get("/api/demo/nope").status_code == 404


def test_check_returns_all_13_findings(client):
    res = client.post("/api/check", json=demo_request())
    assert res.status_code == 200, res.text
    body = res.json()
    assert len(body["findings"]) == 13
    assert {f["verdict"] for f in body["findings"]} <= {"defect", "no_defect", "cant_tell", "contested"}
    assert body["id"].startswith("chk-")


def test_bad_record_is_rejected_with_the_field(client):
    req = demo_request()
    req["record"] = {**req["record"], "financial_years": "2019-20"}  # must be a {value, quote, para} fact
    res = client.post("/api/check", json=req)
    assert res.status_code == 422 and "financial_years" in res.text


def test_stream_sends_steps_then_result(client):
    with client.stream("POST", "/api/check/stream", json=demo_request()) as res:
        kinds = [line.split(": ", 1)[1] for line in res.iter_lines() if line.startswith("event: ")]
    assert kinds[0] == "step" and kinds[-1] == "result" and set(kinds) == {"step", "result"}


def test_extract_needs_a_document(client):
    assert client.post("/api/extract", data={"text": "  "}).status_code == 400


def test_extract_rejects_other_file_types(client):
    res = client.post("/api/extract", files={"files": ("notice.docx", b"PK\x03\x04", "application/octet-stream")})
    assert res.status_code == 400 and "only PDF" in res.json()["detail"]


def test_samples_are_served(client):
    assert {s["id"] for s in client.get("/api/samples").json()} == {"notice_only", "full_set"}
