"""Per-user and site-wide rate limits, as fixed windows counted in Redis.

Fixed window: one counter per user per day (key includes the date), incremented atomically and set to expire.
Simple and cheap; its known weakness is a burst at a window's edge (end of one minute plus start of the
next), which a sliding window or token bucket smooths out. For daily quotas that does not matter.
"""
import time
from dataclasses import dataclass

from fastapi import Depends, HTTPException

from app.auth import User, current_user
from app.services import services
from app.settings import Settings, get_settings


@dataclass
class Window:
    name: str
    limit: int
    seconds: int

    def key(self, who: str) -> str:
        return f"rl:{self.name}:{who}:{int(time.time() // self.seconds)}"

    def retry_after(self) -> int:
        return int(self.seconds - time.time() % self.seconds) + 1


def windows(kind: str, s: Settings) -> list[tuple[Window, str]]:
    """(window, whose counter) pairs a request of this kind must pass."""
    per_day = s.user_checks_per_day if kind == "check" else s.user_extracts_per_day
    return [(Window("minute", s.user_requests_per_minute, 60), "user"),
            (Window(f"{kind}-day", per_day, 86400), "user"),
            (Window("site-day", s.site_requests_per_day, 86400), "site")]


def consume(kind: str, user: User, s: Settings) -> None:
    """Count this request in every window; refuse it (HTTP 429) if any window is over its limit."""
    for w, whose in windows(kind, s):
        who = user.uid if whose == "user" else "all"
        try:
            count = services.counter.incr(w.key(who), w.seconds + 60)
        except Exception:  # Redis hiccup: do not block the user; the model's own quota still applies
            continue
        if count > w.limit:
            from app import db
            db.record(user_id=user.uid, endpoint=kind, status="rate_limited", error=w.name)
            message = {"minute": "Too many requests at once; wait a minute.",
                       "site-day": "The site has reached today's limit for everyone; please try again tomorrow."
                       }.get(w.name, f"You have used today's {w.limit} {kind}s; please try again tomorrow.")
            raise HTTPException(429, message, headers={"Retry-After": str(w.retry_after())})


def remaining(user: User, s: Settings) -> dict:
    left = {}
    for kind in ("check", "extract"):
        w = windows(kind, s)[1][0]
        try:
            used = services.counter.get(w.key(user.uid))
        except Exception:
            used = 0
        left[kind] = {"limit": w.limit, "left": max(0, w.limit - used)}
    return left


def check_quota(user: User = Depends(current_user), s: Settings = Depends(get_settings)) -> User:
    consume("check", user, s)
    return user


def extract_quota(user: User = Depends(current_user), s: Settings = Depends(get_settings)) -> User:
    consume("extract", user, s)
    return user
