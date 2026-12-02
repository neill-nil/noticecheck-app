# NoticeCheck web app. Session 1: API only; the React build stage is added in session 2.
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1
WORKDIR /srv

# Dependencies first: this layer is cached and only rebuilt when requirements.txt changes.
COPY backend/requirements.txt .
RUN pip install -r requirements.txt

COPY backend/ .
RUN useradd --create-home app
USER app

# Cloud Run tells the container which port to listen on through $PORT (8080 by default).
ENV PORT=8080
CMD exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT}
