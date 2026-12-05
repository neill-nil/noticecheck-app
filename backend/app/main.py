"""NoticeCheck web API.

  GET  /api/health              liveness check (Cloud Run and CI use it)
  GET  /api/meta                which model the checks run on
  GET  /api/demo                the demo gallery: High Court cases with the court's findings
  GET  /api/demo/{id}           one demo case: inputs, court findings and a recorded run
  GET  /api/samples             synthetic sample proceedings to try the app with
  GET  /api/me                  the signed-in user, admin flag and today's remaining checks       [sign-in]
  POST /api/extract             PDFs or pasted text -> a draft facts record for the user to confirm [sign-in]
  POST /api/check               run a check and return the report (JSON)                            [sign-in]
  POST /api/check/stream        run a check, streaming each pipeline step (Server-Sent Events)      [sign-in]
  GET  /api/admin/stats         request log summary for the dashboard                               [admin]

Interactive docs (generated from the code): /docs
"""
import asyncio
import json
import logging
import os
import threading
import time
import uuid
from contextlib import asynccontextmanager
from datetime import date
from pathlib import Path

from fastapi import Depends, FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles

from app import db
from app import extract as extractor
from app.auth import User, admin_user, current_user
from app.limits import check_quota, extract_quota, remaining
from app.schemas import DATA, CheckRequest, CheckResult
from app.services import services
from app.settings import Settings, get_settings
from engine.common.llm import BACKENDS
from engine.noticecheck.pipeline import run_case

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
log = logging.getLogger("noticecheck")
DEMO = {c["id"]: c for c in json.loads((DATA / "demo_cases.json").read_text(encoding="utf-8"))}
SAMPLES = [
    {"id": "notice_only", "title": "Notice just received", "stage": "notice_only",
     "text": (DATA / "samples" / "notice_only.txt").read_text(encoding="utf-8")},
    {"id": "full_set", "title": "Notice, reply and demand order", "stage": "full_record",
     "text": (DATA / "samples" / "full_set.txt").read_text(encoding="utf-8")},
]
MAX_FILES, MAX_FILE_BYTES = 6, 5 * 1024 * 1024


@asynccontextmanager
async def lifespan(app: FastAPI):
    await asyncio.to_thread(services.start, get_settings())  # Redis + Postgres, or local stand-ins
    # Build the search indexes in the background: the site starts answering at once (a cold start shows the
    # page a few seconds sooner), and the indexes are normally ready before anyone runs a check.
    threading.Thread(target=warm_indexes, name="warm-indexes", daemon=True).start()
    yield


def warm_indexes():
    from engine.tools.caselaw import _index as caselaw_index
    from engine.tools.statute import statute_search
    started = time.time()
    caselaw_index()
    statute_search("show cause notice")
    logging.getLogger("app").info("search indexes ready in %.1fs", time.time() - started)


app = FastAPI(title="NoticeCheck API", version="0.1.0", lifespan=lifespan,
              description="Checks the procedure of a GST demand proceeding (sections 73/74 CGST Act). "
                          "Procedure only, never whether tax is owed. Not legal advice.")
app.add_middleware(CORSMiddleware, allow_origins=get_settings().cors_origins, allow_methods=["GET", "POST"],
                   allow_headers=["*"])


def model_name(settings: Settings) -> str:
    return settings.nc_model or BACKENDS[settings.nc_backend]["model"][1] or "unknown"


def to_input(req: CheckRequest) -> dict:
    """The research pipeline's input format; the id replaces the court case number (CNR)."""
    case_id = "chk-" + uuid.uuid4().hex[:10]
    return {"cnr": case_id, "view": req.view, "as_of_date": (req.as_of_date or date.today()).isoformat(),
            "record": {**req.record, "cnr": case_id}}


def to_result(out: dict, settings: Settings) -> dict:
    return {"id": out["cnr"], "view": out["view"], "findings": out["findings"], "handoff": out["handoff"],
            "missing_facts_asked": out["missing_facts_asked"], "usage": out["usage"], "model": model_name(settings)}


def log_check(user: User, out: dict | None, started: float, settings: Settings, error: str | None = None):
    u = (out or {}).get("usage", {})
    db.record(user_id=user.uid, endpoint="check", status="error" if error else "ok", model=model_name(settings),
              view=(out or {}).get("view"), llm_calls=u.get("calls", 0), cached_calls=u.get("cached_calls", 0),
              tokens_in=u.get("tokens_in", 0), tokens_out=u.get("tokens_out", 0),
              seconds=round(time.time() - started, 2), error=error,
              defects=sum(f["verdict"] == "defect" for f in out["findings"]) if out else None,
              escalate=out["handoff"]["escalate"] if out else None)


@app.get("/api/health")
def health():
    return {"ok": True, "redis": services.redis_ok, "postgres": services.db_ok}


@app.get("/api/meta")
def meta(settings: Settings = Depends(get_settings)):
    return {"backend": settings.nc_backend, "model": model_name(settings)}


@app.get("/api/demo")
def demo_list():
    return [{"id": c["id"], "court": c["court"], "case_no": c["case_no"], "decision_date": c["decision_date"],
             "court_found": sorted({f["type"] for f in c["court_findings"] if f["finding"] == "defect_found"}),
             "disposition": c["outcome"]["disposition"]} for c in DEMO.values()]


@app.get("/api/demo/{case_id}")
def demo_case(case_id: str):
    if case_id not in DEMO:
        raise HTTPException(404, "no such demo case")
    return DEMO[case_id]


@app.get("/api/me")
def me(user: User = Depends(current_user), settings: Settings = Depends(get_settings)):
    return {**user.model_dump(), "limits": remaining(user, settings)}


@app.get("/api/admin/stats")
def admin_stats(days: int = Query(14, ge=1, le=90), _: User = Depends(admin_user),
                settings: Settings = Depends(get_settings)):
    return db.stats(services.engine, days, settings.price_in_per_m, settings.price_out_per_m)


@app.get("/api/samples")
def samples():
    return SAMPLES


@app.post("/api/extract")
def extract(files: list[UploadFile] = File(default=[]), text: str = Form(""),
            user: User = Depends(extract_quota), settings: Settings = Depends(get_settings)):
    """Multipart form: up to 6 PDF or .txt files and/or pasted text."""
    if len(files) > MAX_FILES:
        raise HTTPException(400, f"At most {MAX_FILES} files at a time.")
    docs = []
    for f in files:
        data = f.file.read(MAX_FILE_BYTES + 1)
        if len(data) > MAX_FILE_BYTES:
            raise HTTPException(400, f"{f.filename}: larger than 5 MB.")
        name = f.filename or "document"
        if name.lower().endswith(".pdf") or data[:5] == b"%PDF-":
            try:
                body = extractor.pdf_text(data)
            except Exception:
                raise HTTPException(400, f"{name}: could not read this PDF.") from None
            if len(body.strip()) < 50:
                raise HTTPException(400, f"{name}: no text found. It is probably a scanned image; "
                                         "paste the text instead.")
        elif name.lower().endswith(".txt"):
            body = data.decode("utf-8", errors="replace")
        else:
            raise HTTPException(400, f"{name}: only PDF and .txt files are accepted.")
        docs.append((name, body))
    if text.strip():
        docs.append(("pasted text", text))
    if not docs:
        raise HTTPException(400, "Upload a document or paste its text.")
    started = time.time()
    entry = {"user_id": user.uid, "endpoint": "extract", "model": model_name(settings)}
    try:
        result = extractor.extract(docs, settings.nc_backend, settings.nc_model or None)
    except ValueError as e:
        raise HTTPException(400, str(e)) from None
    except Exception as e:
        log.exception("extraction failed")
        db.record(**entry, status="error", seconds=round(time.time() - started, 2), error=type(e).__name__)
        raise HTTPException(502, "Reading the documents failed; please try again shortly.") from None
    u, cached = result["usage"], result["cached"]
    db.record(**entry, status="ok", view=result["view"], llm_calls=0 if cached else 1, cached_calls=int(cached),
              tokens_in=0 if cached else u["tokens_in"], tokens_out=0 if cached else u["tokens_out"],
              seconds=round(time.time() - started, 2))
    return result


@app.post("/api/check", response_model=CheckResult)
def check(req: CheckRequest, user: User = Depends(check_quota), settings: Settings = Depends(get_settings)):
    # A plain `def` endpoint: FastAPI runs it in a worker thread, so the slow model calls inside
    # do not block other requests.
    started = time.time()
    try:
        out, _ = run_case(to_input(req), settings.pipeline_config())
    except Exception as e:
        log.exception("check failed")
        log_check(user, None, started, settings, error=type(e).__name__)
        raise HTTPException(502, "The model service failed; please try again shortly.") from None
    log_check(user, out, started, settings)
    return to_result(out, settings)


@app.post("/api/check/stream")
async def check_stream(req: CheckRequest, user: User = Depends(check_quota), settings: Settings = Depends(get_settings)):
    """Server-Sent Events: `step` events while the pipeline runs, then one `result` (or `error`) event."""
    loop = asyncio.get_running_loop()
    queue: asyncio.Queue = asyncio.Queue()
    inp, cfg = to_input(req), settings.pipeline_config()

    def emit(kind: str, data: dict):  # called from the worker thread; hands the event to the event loop
        loop.call_soon_threadsafe(queue.put_nowait, (kind, data))

    def work():
        started = time.time()
        try:
            out, _ = run_case(inp, cfg, on_step=lambda step: emit("step", step))
        except Exception as e:
            log.exception("check failed")
            log_check(user, None, started, settings, error=type(e).__name__)
            emit("error", {"message": "The model service failed; please try again shortly."})
            return
        log_check(user, out, started, settings)
        emit("result", CheckResult(**to_result(out, settings)).model_dump())

    loop.run_in_executor(None, work)

    async def events():
        while True:
            kind, data = await queue.get()
            yield f"event: {kind}\ndata: {json.dumps(data, default=str)}\n\n"
            if kind != "step":
                return

    return StreamingResponse(events(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


# The built React app (frontend/dist, or /srv/static in the container). Every path that is not an API route
# or a real file gets index.html, so the browser-side router can handle URLs like /demo/<id> on reload.
STATIC = Path(os.environ.get("NC_STATIC_DIR", Path(__file__).resolve().parents[2] / "frontend" / "dist")).resolve()
if (STATIC / "index.html").is_file():
    app.mount("/assets", StaticFiles(directory=STATIC / "assets"), name="assets")

    @app.middleware("http")
    async def cache_headers(request, call_next):
        """Built files have a content hash in their name, so browsers may keep them for a year; the page itself
        must always be re-checked so a new deploy shows up at once."""
        response = await call_next(request)
        if request.url.path.startswith("/assets/"):
            response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
        elif not request.url.path.startswith("/api/"):
            response.headers.setdefault("Cache-Control", "no-cache")
        return response

    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str):
        if path.startswith("api/"):
            raise HTTPException(404, "no such API route")
        file = (STATIC / path).resolve()
        if path and file.is_file() and STATIC in file.parents:  # no escaping the folder with ../
            return FileResponse(file)
        return FileResponse(STATIC / "index.html")
