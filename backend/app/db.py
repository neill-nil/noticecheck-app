"""The request log (one row per check or extraction) and the dashboard's numbers.

Only metadata is stored: who (an opaque user id), what kind of request, which model, how many model calls
and tokens, how long it took, and the outcome. Never the documents or the facts in them.
"""
import logging
import statistics
from datetime import datetime, timedelta, timezone

from sqlmodel import Field, Session, SQLModel, select

log = logging.getLogger("noticecheck")


class RequestLog(SQLModel, table=True):
    __tablename__ = "request_log"
    id: int | None = Field(default=None, primary_key=True)
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc), index=True)
    user_id: str = Field(index=True)
    endpoint: str  # "check" or "extract"
    status: str  # "ok", "error" or "rate_limited"
    model: str | None = None
    view: str | None = None
    llm_calls: int = 0
    cached_calls: int = 0
    tokens_in: int = 0
    tokens_out: int = 0
    seconds: float = 0.0  # wall-clock time of the whole request, as the user experienced it
    defects: int | None = None
    escalate: bool | None = None
    error: str | None = None


def record(**fields) -> None:
    """Write one row; a logging failure must never fail the user's request."""
    from app.services import services
    try:
        with Session(services.engine) as s:
            s.add(RequestLog(**fields))
            s.commit()
    except Exception:
        log.exception("could not write the request log")


def _pct(values: list[float], q: float) -> float | None:
    if not values:
        return None
    if len(values) == 1:
        return round(values[0], 2)
    return round(statistics.quantiles(values, n=100, method="inclusive")[int(q) - 1], 2)


def _summary(rows: list[RequestLog], price_in: float, price_out: float) -> dict:
    ok = [r for r in rows if r.status == "ok"]
    calls = sum(r.llm_calls for r in rows)
    cached = sum(r.cached_calls for r in rows)
    t_in, t_out = sum(r.tokens_in for r in rows), sum(r.tokens_out for r in rows)
    secs = [r.seconds for r in ok]
    return {
        "requests": len(rows), "ok": len(ok), "errors": sum(r.status == "error" for r in rows),
        "rate_limited": sum(r.status == "rate_limited" for r in rows),
        "users": len({r.user_id for r in rows}),
        "llm_calls": calls, "cached_calls": cached,
        "cache_hit_rate": round(cached / (calls + cached), 3) if calls + cached else None,
        "tokens_in": t_in, "tokens_out": t_out,
        "est_cost_usd": round(t_in / 1e6 * price_in + t_out / 1e6 * price_out, 4),
        "p50_seconds": _pct(secs, 50), "p95_seconds": _pct(secs, 95),
    }


def stats(engine, days: int, price_in: float, price_out: float) -> dict:
    """Totals, a per-day series and the latest requests. Aggregated in Python: fine at this scale
    (hundreds of rows); a busy site would aggregate in SQL or keep daily rollups."""
    since = datetime.now(timezone.utc) - timedelta(days=days)
    with Session(engine) as s:
        rows = list(s.exec(select(RequestLog).where(RequestLog.created_at >= since).order_by(RequestLog.created_at)))
    by_day: dict[str, list[RequestLog]] = {}
    for r in rows:
        by_day.setdefault(r.created_at.strftime("%Y-%m-%d"), []).append(r)
    today = datetime.now(timezone.utc).date()
    daily = []
    for i in range(days - 1, -1, -1):
        d = (today - timedelta(days=i)).isoformat()
        daily.append({"date": d, **_summary(by_day.get(d, []), price_in, price_out)})
    recent = [{"time": r.created_at.isoformat(), "user": r.user_id[:6], "endpoint": r.endpoint, "status": r.status,
               "model": r.model, "llm_calls": r.llm_calls, "cached_calls": r.cached_calls,
               "tokens": r.tokens_in + r.tokens_out, "seconds": r.seconds, "defects": r.defects,
               "escalate": r.escalate, "error": r.error} for r in reversed(rows[-25:])]
    return {"days": days, "prices": {"in_per_m": price_in, "out_per_m": price_out},
            "totals": _summary(rows, price_in, price_out),
            "by_endpoint": {e: _summary([r for r in rows if r.endpoint == e], price_in, price_out)
                            for e in ("check", "extract")},
            "daily": daily, "recent": recent}
