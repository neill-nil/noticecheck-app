"""Connections to the shared services (Redis, Postgres), with local stand-ins.

If REDIS_URL / DATABASE_URL are empty, LOCAL_SERVICES is true, or a service cannot be reached at startup,
the app uses an in-memory limiter, the disk cache and a SQLite file instead, and says so in the log. That
keeps local development and the tests working without accounts or network access.
"""
import json
import logging
import threading
import time

import redis
from sqlalchemy import Engine
from sqlmodel import SQLModel, create_engine

from app.settings import Settings
from engine.common import llm

log = logging.getLogger("noticecheck")


class MemoryCounter:
    """Expiring counters in this process only (one Cloud Run instance; resets on restart)."""

    def __init__(self):
        self.data: dict[str, tuple[int, float]] = {}
        self.lock = threading.Lock()

    def incr(self, key: str, ttl: int) -> int:
        with self.lock:
            now = time.time()
            count, expires = self.data.get(key, (0, now + ttl))
            if expires < now:
                count, expires = 0, now + ttl
            self.data[key] = (count + 1, expires)
            return count + 1

    def get(self, key: str) -> int:
        count, expires = self.data.get(key, (0, 0))
        return count if expires >= time.time() else 0


class RedisCounter:
    def __init__(self, client: redis.Redis):
        self.client = client

    def incr(self, key: str, ttl: int) -> int:
        # INCR is atomic, so two requests at the same moment can never both see the same count.
        pipe = self.client.pipeline()
        pipe.incr(key)
        pipe.expire(key, ttl)  # the key names one window (its start time is in the key), so it just has to outlive it
        return int(pipe.execute()[0])

    def get(self, key: str) -> int:
        return int(self.client.get(key) or 0)


class RedisLLMCache:
    """The engine's model-answer cache, kept in Redis so every server instance shares it."""

    def __init__(self, client: redis.Redis, ttl_seconds: int):
        self.client, self.ttl = client, ttl_seconds

    def get(self, key: str) -> dict | None:
        try:
            raw = self.client.get(f"llm:{key}")
            return json.loads(raw) if raw else None
        except redis.RedisError:
            return None  # a cache failure is just a miss

    def set(self, key: str, value: dict) -> None:
        try:
            self.client.set(f"llm:{key}", json.dumps(value), ex=self.ttl)
        except redis.RedisError:
            pass


class Services:
    def __init__(self):
        self.counter: MemoryCounter | RedisCounter = MemoryCounter()
        self.engine: Engine | None = None
        self.redis_ok = self.db_ok = False

    def start(self, settings: Settings) -> None:
        self._start_redis(settings)
        self._start_db(settings)

    def _start_redis(self, settings: Settings) -> None:
        if settings.redis_url and not settings.local_services:
            try:
                client = redis.Redis.from_url(settings.redis_url, socket_timeout=3, socket_connect_timeout=3)
                client.ping()
                self.counter = RedisCounter(client)
                llm.set_cache(RedisLLMCache(client, settings.cache_ttl_hours * 3600))
                self.redis_ok = True
                log.info("redis: connected")
                return
            except redis.RedisError as e:
                log.warning("redis: unreachable (%s); using in-memory limits and the disk cache", type(e).__name__)
        llm.set_cache(llm.DiskCache(llm.CACHE_DIR, settings.cache_ttl_hours * 3600))

    def _start_db(self, settings: Settings) -> None:
        from app import db  # noqa: F401  (registers the tables)
        url = settings.database_url
        if url and not settings.local_services:
            # psycopg 3 driver; prepare_threshold=None because Neon's connection pooler (PgBouncer) cannot
            # keep server-side prepared statements across pooled connections.
            url = url.replace("postgresql://", "postgresql+psycopg://", 1).replace("postgres://", "postgresql+psycopg://", 1)
            try:
                engine = create_engine(url, pool_pre_ping=True, pool_size=3, max_overflow=2,
                                       connect_args={"prepare_threshold": None, "connect_timeout": 5})
                SQLModel.metadata.create_all(engine)
                self.engine, self.db_ok = engine, True
                log.info("postgres: connected")
                return
            except Exception as e:
                log.warning("postgres: unreachable (%s); using a local SQLite file", type(e).__name__)
        llm.WORK_DIR.mkdir(parents=True, exist_ok=True)
        self.engine = create_engine(f"sqlite:///{llm.WORK_DIR / 'requests.db'}",
                                    connect_args={"check_same_thread": False})
        SQLModel.metadata.create_all(self.engine)


services = Services()
