# NoticeCheck

**Live: https://noticecheck-37ywyjpd3q-as.a.run.app**

Checks the **procedure** of an Indian GST demand proceeding (show cause notice → reply → personal hearing →
demand order under sections 73/74 of the CGST Act). For each of 13 procedural defects it answers *defect*,
*no defect*, *contested* or *can't tell*, cites the section, quotes the record, and says whether a
professional should take over. It never decides whether tax is owed. **Not legal advice.**

The checking engine is the research system from
[gst-scn-compliance-audit](https://github.com/neill-nil/gst-scn-compliance-audit) (LMA Group Project 2026,
team Bleed Tokens), wrapped as a web service. On 125 held-out High Court cases, when it flagged a defect the
court agreed 81% of the time, and it caught about 4 in 10 of the defects the courts found (it answers
"can't tell" rather than guess when a fact is missing). The court-case gallery shows its recorded reports
next to what each court actually decided.

![A court case: NoticeCheck's report beside the court's findings](docs/screenshots/court-case.png)

<p>
  <img src="docs/screenshots/home.png" alt="Home page" width="66%">
  <img src="docs/screenshots/court-case-phone.png" alt="The same case on a phone" width="30%">
</p>

## How it is built
| Part | What it does |
|---|---|
| **React + TypeScript** (Vite, Tailwind) | Upload or paste documents, confirm the extracted facts, watch the checks run live, read the report. The admin dashboard is code-split so its chart library loads only when opened. |
| **FastAPI** | Wraps the research pipeline; streams each step to the browser with Server-Sent Events. PDF text is read with pypdf and facts are extracted by the model, with every quote checked against the text. |
| **Gemini** (free tier) | gemini-3.5-flash-lite, the paper's "NoticeCheck with Gemini" configuration. Switchable with `NC_BACKEND` / `NC_MODEL`. |
| **Firebase Auth** | Google sign-in. The backend verifies each ID token itself (signature against Google's public keys, audience, issuer, expiry), so no service-account key is needed. |
| **Redis** (Upstash) | Per-user and site-wide rate limits (fixed windows, atomic `INCR`), and a shared 24-hour cache of model answers. |
| **Postgres** (Neon) | A request log (usage numbers only, never document text) behind the admin dashboard: requests, cache hit rate, p50/p95 latency, tokens and estimated cost. |
| **Graceful fallback** | If Redis or Postgres is unreachable the app keeps working with in-memory limits, a disk cache and SQLite; `/api/health` says which is in use. |
| **Docker + Cloud Run** | One container serves the API and the built site; scales to zero, at most one instance. |
| **GitHub Actions** | Tests, then an eval gate on 30 court cases, then deploy (details below). |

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

## CI, eval gate and deploy
Every push and pull request runs `.github/workflows/ci.yml`:
1. **test**: backend tests and a type-checked build of the site.
2. **eval**: the checker runs on 30 held-out High Court cases (`backend/eval/`) and is scored against what
   the courts decided. It fails if F1 or precision falls more than a noise margin below the research
   baseline (`gate.json`; three runs of the same system scored F1 0.45 to 0.62 on these cases, so smaller
   drops can be chance). Model answers are cached between runs, so an unchanged pipeline makes no calls.
   Run it locally with `cd backend && .venv/bin/python -m eval.run_eval`.
3. **deploy** (pushes to main only): builds the container, pushes it to Artifact Registry and deploys it to
   Cloud Run (scale to zero, at most one instance), then calls `/api/health`. GitHub signs in to Google
   through Workload Identity Federation, so no Google key is stored in GitHub; the app's keys live in
   Secret Manager.

One-time Google Cloud setup: `deploy/setup.sh` (reads `.env`, never prints a key).

## Layout
| Path | What |
|---|---|
| `backend/engine/` | The research pipeline (plan → rule/model checks → verifier → hand-off) and its tools |
| `backend/app/` | FastAPI app: endpoints and live progress (SSE), Firebase token checks (`auth.py`), rate limits (`limits.py`), Redis/Postgres connections (`services.py`), request log and dashboard numbers (`db.py`) |
| `backend/data/` | Statute corpus, case-law paragraphs, record schema, demo cases, synthetic sample proceedings |
| `frontend/` | React + TypeScript site (Vite, Tailwind): new check, live progress, report, court-case gallery |
| `backend/eval/` | Eval gate: 30 court cases, scorer, baseline and noise margin |
| `Dockerfile` | Container image for Cloud Run |
| `deploy/setup.sh`, `.github/workflows/ci.yml` | Google Cloud setup; CI and deploy |

## Data
Case-law paragraphs and demo cases come from Indian High Court judgments published in the eCourts dataset
on AWS Open Data (CC-BY-4.0). Statute text is from the CGST Act, CGST Rules and CBIC notifications (see
`backend/data/corpus/SOURCES.md`). Evaluation cases are excluded from the case-law search.
