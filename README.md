# System Problem Solver by Krishna

An AI guide inspired by the teachings of the **Bhagavad Gita**, built to help users reflect on everyday challenges with compassion, verified scripture grounding, practical actions, daily lessons, voice interaction, and user-controlled personal memory.

> **Transparency Principle:** This application is an AI guide inspired by the Bhagavad Gita—not Lord Krishna and not a divine authority. Every quoted verse is hydrated from verified database records with source attribution.

---

## Current Status

- **Phase 1 (Foundation):** Implemented — FastAPI backend (`health`, `username`/`password` auth + rotating refresh tokens, `/users/me`, `/users/me/preferences`, audit logs, rate limiting), `0001_foundation.sql`, Next.js web shell (`/`, `/login`, `/register`, `/settings`, route shells), and CI workflow.
- **Next:** Start Docker services to verify live PostgreSQL + Redis + MinIO integration, then proceed to **Phase 2 (Scripture Knowledge Base & Ingestion)**.

---

## Architecture Stack

| Layer | Technology |
|---|---|
| Frontend | Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS v4 |
| Backend & AI Service | Python 3.12+ (`3.14` verified), FastAPI (Modular Monolith), Pydantic v2, SQLAlchemy 2 (async), Argon2 + JWT |
| Database & Vector Search | PostgreSQL 16 + `pgvector` |
| Cache & Rate Limiting | Redis 7 |
| Object Storage | S3-compatible (RustFS locally, AWS S3 in production) |
| AI / Voice Providers | Env-configurable adapters (defaulting to **Gemini**; mockable for tests) |
| Local Orchestration | Docker & Docker Compose |

See [Implementation Plan](docs/architecture/implementation-plan.md) for the full architecture, ADRs, checklist, and Phase 1–6 roadmap.

---

## Local Prerequisites

- **Docker Desktop** (`29.x+`) & **Docker Compose**
- **Python** (`3.12+`) & **`uv`**
- **Node.js** (`20+` / `24+`) & **`npm`**
- **Git**

---

## Running Locally

### 1. Environment Configuration
```powershell
Copy-Item .env.example .env
```
Update `JWT_SECRET_KEY` and database/MinIO placeholders in `.env`.

### 2. Infrastructure (PostgreSQL + pgvector, Redis, RustFS S3)
Ensure Docker Desktop is running, then start the backing services (which automatically apply `database/migrations/0001_foundation.sql` on an empty volume):
```powershell
docker compose up -d postgres redis rustfs rustfs-init
docker compose ps -a
```

### 3. Backend (FastAPI)
```powershell
cd backend
uv sync
uv run uvicorn app.main:app --reload --port 8000
```
API docs: `http://localhost:8000/api/v1/docs`  
Health check: `http://localhost:8000/api/v1/health`

Run backend checks & tests:
```powershell
cd backend
uv run ruff check .
uv run pytest -v
```

### 4. Frontend (Next.js)
```powershell
cd frontend
npm.cmd install
npm.cmd run dev
```
Web app: `http://localhost:3000`

Run frontend checks & tests:
```powershell
cd frontend
npm.cmd run lint
npm.cmd run typecheck
npm.cmd run test
npm.cmd run build
```

### 5. Full Stack via Docker Compose (Optional `app` profile)
```powershell
docker compose --profile app up --build
```
