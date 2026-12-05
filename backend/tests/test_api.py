"""API tests with a fake model and a fake signed-in user, so they run offline, free and in CI."""
import json
import time

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient

import app.auth as auth
import engine.noticecheck.pipeline as pipeline
from app.auth import User, current_user
from app.main import DEMO, app
from app.services import MemoryCounter, services
from app.settings import get_settings

USER = User(uid="user-1", email="friend@example.com")
ADMIN = User(uid="admin-1", email="admin@example.com", is_admin=True)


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
        services.counter = MemoryCounter()  # fresh rate-limit counters for every test
        app.dependency_overrides[current_user] = lambda: USER
        yield c
        app.dependency_overrides.clear()


def as_user(user):
    app.dependency_overrides[current_user] = lambda: user


def demo_request():
    case = next(iter(DEMO.values()))
    inp = case["inputs"]["full_record"]
    return {"record": inp["record"], "view": "full_record", "as_of_date": inp["as_of_date"]}


def test_health(client):
    assert client.get("/api/health").json()["ok"] is True


def test_demo_gallery_is_public(client):
    app.dependency_overrides.clear()
    cases = client.get("/api/demo").json()
    assert len(cases) == len(DEMO) and all(c["court_found"] for c in cases)
    assert client.get("/api/demo/nope").status_code == 404


def test_check_needs_sign_in(client):
    app.dependency_overrides.clear()
    res = client.post("/api/check", json=demo_request())
    assert res.status_code == 401 and "sign in" in res.json()["detail"]


def test_check_returns_all_13_findings_and_is_logged(client):
    res = client.post("/api/check", json=demo_request())
    assert res.status_code == 200, res.text
    body = res.json()
    assert len(body["findings"]) == 13 and body["id"].startswith("chk-")
    as_user(ADMIN)
    recent = client.get("/api/admin/stats?days=1").json()["recent"]
    assert recent[0]["endpoint"] == "check" and recent[0]["status"] == "ok" and recent[0]["user"] == "user-1"[:6]


def test_bad_record_is_rejected_with_the_field(client):
    req = demo_request()
    req["record"] = {**req["record"], "financial_years": "2019-20"}  # must be a {value, quote, para} fact
    res = client.post("/api/check", json=req)
    assert res.status_code == 422 and "financial_years" in res.text


def test_stream_sends_steps_then_result(client):
    with client.stream("POST", "/api/check/stream", json=demo_request()) as res:
        kinds = [line.split(": ", 1)[1] for line in res.iter_lines() if line.startswith("event: ")]
    assert kinds[0] == "step" and kinds[-1] == "result" and set(kinds) == {"step", "result"}


def test_rate_limit_per_minute(client):
    limit = get_settings().user_requests_per_minute
    codes = [client.post("/api/check", json=demo_request()).status_code for _ in range(limit + 1)]
    assert codes[:limit] == [200] * limit and codes[-1] == 429
    me = client.get("/api/me").json()
    # the refused request stopped at the minute window, so it did not use up any of the daily quota
    assert me["limits"]["check"]["left"] == get_settings().user_checks_per_day - limit


def test_dashboard_is_admin_only(client):
    assert client.get("/api/admin/stats").status_code == 403
    as_user(ADMIN)
    stats = client.get("/api/admin/stats?days=7").json()
    assert len(stats["daily"]) == 7 and "p95_seconds" in stats["totals"]


def test_extract_needs_a_document(client):
    assert client.post("/api/extract", data={"text": "  "}).status_code == 400


def test_extract_rejects_other_file_types(client):
    res = client.post("/api/extract", files={"files": ("notice.docx", b"PK\x03\x04", "application/octet-stream")})
    assert res.status_code == 400 and "only PDF" in res.json()["detail"]


def test_samples_are_served(client):
    assert {s["id"] for s in client.get("/api/samples").json()} == {"notice_only", "full_set"}


# --- Firebase token verification, with our own key pair standing in for Google's ---

@pytest.fixture
def keypair(monkeypatch):
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    monkeypatch.setattr(auth, "signing_keys", lambda: {"k1": key.public_key()})
    return key


def token(key, **override):
    now = int(time.time())
    claims = {"aud": "test-project", "iss": "https://securetoken.google.com/test-project", "sub": "uid-9",
              "iat": now, "exp": now + 3600, "email": "admin@example.com", "email_verified": True, **override}
    return jwt.encode(claims, key, algorithm="RS256", headers={"kid": "k1"})


def test_valid_token_and_admin_flag(keypair):
    user = auth.verify_token(token(keypair), get_settings())
    assert user.uid == "uid-9" and user.is_admin


def test_unverified_email_is_never_admin(keypair):
    assert not auth.verify_token(token(keypair, email_verified=False), get_settings()).is_admin


@pytest.mark.parametrize("bad", [{"aud": "someone-else"}, {"exp": int(time.time()) - 3600},
                                 {"iss": "https://evil.example"}])
def test_bad_tokens_are_rejected(keypair, bad):
    with pytest.raises(jwt.PyJWTError):
        auth.verify_token(token(keypair, **bad), get_settings())


def test_token_signed_by_another_key_is_rejected(keypair):
    other = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    with pytest.raises(jwt.PyJWTError):
        auth.verify_token(token(other), get_settings())
