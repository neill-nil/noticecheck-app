# NoticeCheck app

A web app that checks the **procedure** of an Indian GST demand proceeding (show cause notice → reply →
personal hearing → demand order under sections 73/74 of the CGST Act). For each of 13 procedural defects it
answers *defect*, *no defect*, *contested* or *can't tell*, cites the section, quotes the record, and says
whether a professional should take over. It never decides whether tax is owed. **Not legal advice.**

The checking engine is the research system from
[gst-scn-compliance-audit](https://github.com/neill-nil/gst-scn-compliance-audit) (LMA Group Project 2026,
team Bleed Tokens), wrapped as a web service.

## Run locally
Two terminals:
```
# 1. API (http://localhost:8080, docs at /docs)
cd backend
uv venv .venv && uv pip install --python .venv -r requirements.txt -r requirements-dev.txt
cp ../.env.example ../.env          # then add GEMINI_API_KEY
.venv/bin/uvicorn app.main:app --reload --port 8080

# 2. Website with hot reload (http://localhost:5173; /api is forwarded to the API)
cd frontend
npm install
npm run dev
```
Tests (offline, fake model): `cd backend && .venv/bin/python -m pytest -q tests`

Production-like, one container (the Firebase web settings are passed in at build time):
```
docker build $(grep '^VITE_' .env | sed 's/^/--build-arg /') -t noticecheck .
docker run --env-file .env -p 8080:8080 noticecheck        # then open http://localhost:8080
```
Without `REDIS_URL` / `DATABASE_URL` (or when they cannot be reached) the app falls back to in-memory rate limits,
a disk cache and a local SQLite request log, and `/api/health` reports which is in use.

## Layout
| Path | What |
|---|---|
| `backend/engine/` | The research pipeline (plan → rule/model checks → verifier → hand-off) and its tools |
| `backend/app/` | FastAPI app: endpoints and live progress (SSE), Firebase token checks (`auth.py`), rate limits (`limits.py`), Redis/Postgres connections (`services.py`), request log and dashboard numbers (`db.py`) |
| `backend/data/` | Statute corpus, case-law paragraphs, record schema, demo cases, synthetic sample proceedings |
| `frontend/` | React + TypeScript site (Vite, Tailwind): new check, live progress, report, court-case gallery |
| `Dockerfile` | Container image for Cloud Run |

## Data
Case-law paragraphs and demo cases come from Indian High Court judgments published in the eCourts dataset
on AWS Open Data (CC-BY-4.0). Statute text is from the CGST Act, CGST Rules and CBIC notifications (see
`backend/data/corpus/SOURCES.md`). Evaluation cases are excluded from the case-law search.
