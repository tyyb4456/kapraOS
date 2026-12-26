# ── Stage 1: build dependencies ──────────────────────────────────
FROM python:3.12-slim AS builder

WORKDIR /app

# Install uv for fast, reproducible installs
COPY --from=ghcr.io/astral-sh/uv:latest /uv /usr/local/bin/uv

# Copy dependency manifests first for layer caching
COPY pyproject.toml uv.lock ./

# Slow connections: allow large wheels to finish, and keep finished downloads
# in a build cache so that a retry does not start again from zero.
ENV UV_HTTP_TIMEOUT=600 UV_CONCURRENT_DOWNLOADS=4 UV_LINK_MODE=copy

# Install production dependencies into a virtual env
RUN --mount=type=cache,target=/root/.cache/uv uv sync --frozen --no-dev --no-install-project

# ── Stage 2: runtime ─────────────────────────────────────────────
FROM python:3.12-slim AS runtime

WORKDIR /app

# Copy the virtual env from the builder
COPY --from=builder /app/.venv /app/.venv

# Make sure the venv's binaries are on PATH
ENV PATH="/app/.venv/bin:$PATH"

# Copy application source
COPY alembic.ini ./
COPY alembic/ ./alembic/
COPY app/ ./app/

EXPOSE 8000

# Run Alembic migrations, then start the FastAPI server
CMD ["sh", "-c", "alembic upgrade head && uvicorn app.main:app --host 0.0.0.0 --port 8000"]
