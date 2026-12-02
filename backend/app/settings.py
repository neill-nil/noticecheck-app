"""App settings, read from environment variables (and the repo-root .env in local development).

pydantic-settings maps each field to an env var of the same name (case-insensitive), converts the type and
fails at startup if a value is malformed, so a bad deploy config is caught before the first request.
"""
from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

REPO_ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=REPO_ROOT / ".env", extra="ignore")

    # Which LLM runs the checks: "gemini" (free tier; the "NoticeCheck with Gemini" configuration) or
    # "openrouter" (e.g. qwen/qwen3-8b, the paper's small model). Empty model = the backend's default.
    nc_backend: str = "gemini"
    nc_model: str | None = None
    nc_max_tool_calls: int = 8
    nc_max_tokens: int = 1500

    # Browser origins allowed to call the API during development (the Vite dev server).
    cors_origins: list[str] = ["http://localhost:5173"]

    def pipeline_config(self) -> dict:
        """The research pipeline's configuration: every component on, as in the paper's full system."""
        return {"backend": self.nc_backend, "model": self.nc_model or None, "seed": 1, "temperature": 0.0,
                "tools": True, "retrieval": True, "verifier": True, "handoff": True,
                "max_tool_calls": self.nc_max_tool_calls, "max_tokens": self.nc_max_tokens}


@lru_cache
def get_settings() -> Settings:
    return Settings()
