# Stage 1: Build React + Vite production bundle
FROM node:22-slim AS frontend-builder

WORKDIR /app/frontend
COPY frontend/package.json frontend/pnpm-lock.yaml frontend/pnpm-workspace.yaml frontend/.npmrc ./
RUN corepack enable && corepack pnpm install --frozen-lockfile

COPY frontend/ ./
RUN corepack pnpm run build

# Stage 2: FastAPI + scikit-learn + lightkurve runtime serving API & static SPA
FROM python:3.12-slim AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PORT=7860

WORKDIR /app/backend

COPY backend/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

COPY backend/ ./
COPY --from=frontend-builder /app/frontend/dist /app/frontend/dist

# Ensure cache and model directories are writable for non-root container hosts (e.g. HF Spaces UID 1000)
RUN mkdir -p /app/backend/data_cache/lightcurves /app/backend/models && \
    chmod -R 777 /app/backend/data_cache /app/backend/models

EXPOSE 7860

CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-7860}"]
