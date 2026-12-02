"""NoticeCheck web API.

  GET  /api/health              liveness check (Cloud Run and CI use it)
  GET  /api/meta                which model the checks run on
  GET  /api/demo                the demo gallery: High Court cases with the court's findings
  GET  /api/demo/{id}           one demo case: inputs, court findings and a recorded run
  POST /api/check               run a check and return the report (JSON)
  POST /api/check/stream        run a check and stream each pipeline step as it happens (Server-Sent Events)

Interactive docs (generated from the code): /docs
"""
import asyncio
import json
import logging
import uuid
from contextlib import asynccontextmanager
from datetime import date

from fastapi import Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse

from app.schemas import DATA, CheckRequest, CheckResult
from app.settings import Settings, get_settings
from engine.common.llm import BACKENDS
from engine.noticecheck.pipeline import run_case

log = logging.getLogger("noticecheck")
DEMO = {c["id"]: c for c in json.loads((DATA / "demo_cases.json").read_text(encoding="utf-8"))}


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Build the search indexes once at startup, so the first user does not wait for them.
    from engine.tools.caselaw import _index as caselaw_index
    from engine.tools.statute import statute_search
    await asyncio.to_thread(caselaw_index)
    await asyncio.to_thread(statute_search, "show cause notice")
    yield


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


@app.get("/api/health")
def health():
    return {"ok": True}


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


@app.post("/api/check", response_model=CheckResult)
def check(req: CheckRequest, settings: Settings = Depends(get_settings)):
    # A plain `def` endpoint: FastAPI runs it in a worker thread, so the slow model calls inside
    # do not block other requests.
    try:
        out, _ = run_case(to_input(req), settings.pipeline_config())
    except Exception:
        log.exception("check failed")
        raise HTTPException(502, "The model service failed; please try again shortly.") from None
    return to_result(out, settings)


@app.post("/api/check/stream")
async def check_stream(req: CheckRequest, settings: Settings = Depends(get_settings)):
    """Server-Sent Events: `step` events while the pipeline runs, then one `result` (or `error`) event."""
    loop = asyncio.get_running_loop()
    queue: asyncio.Queue = asyncio.Queue()
    inp, cfg = to_input(req), settings.pipeline_config()

    def emit(kind: str, data: dict):  # called from the worker thread; hands the event to the event loop
        loop.call_soon_threadsafe(queue.put_nowait, (kind, data))

    def work():
        try:
            out, _ = run_case(inp, cfg, on_step=lambda step: emit("step", step))
            emit("result", CheckResult(**to_result(out, settings)).model_dump())
        except Exception:
            log.exception("check failed")
            emit("error", {"message": "The model service failed; please try again shortly."})

    loop.run_in_executor(None, work)

    async def events():
        while True:
            kind, data = await queue.get()
            yield f"event: {kind}\ndata: {json.dumps(data, default=str)}\n\n"
            if kind != "step":
                return

    return StreamingResponse(events(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})
