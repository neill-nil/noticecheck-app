# Stage 1: build the React app into static files. Node exists only in this stage.
FROM node:22-slim AS frontend
WORKDIR /app
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ .
# The Firebase web settings are public (they ship to every browser) but are needed when the site is built.
ARG VITE_FIREBASE_API_KEY VITE_FIREBASE_AUTH_DOMAIN VITE_FIREBASE_PROJECT_ID VITE_FIREBASE_APP_ID
RUN npm run build

# Stage 2: the runtime image. Python + the API + the built files; no Node, no source maps, no dev tools.
FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 NC_STATIC_DIR=/srv/static
WORKDIR /srv

# Dependencies first: this layer is cached and only rebuilt when requirements.txt changes.
COPY backend/requirements.txt .
RUN pip install -r requirements.txt

COPY backend/ .
COPY --from=frontend /app/dist /srv/static
RUN useradd --create-home app
USER app

# Cloud Run tells the container which port to listen on through $PORT (8080 by default).
ENV PORT=8080
CMD exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT}
