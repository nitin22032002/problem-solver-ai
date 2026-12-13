# Implementation Plan — System Problem Solver by Krishna

**Date:** 2026-12-13  
**Deliverable:** Section 20 (Step 1 — Inspect & Plan)

---

## 1. Repository & Environment Assessment

### Workspace State
- `d:\Problem Solver` started as an **empty directory** (no existing source code, tests, CI workflows, or Git repository).
- All Step 1 planning, database foundation migrations, contracts, Docker Compose, and environment templates are being established cleanly from scratch.

### Local Toolchain Verification
| Tool | Status | Version / Note |
|---|---|---|
| Git | Installed | `2.37.3` |
| Docker & Docker Compose | Installed | Docker `29.8.1`, Compose `v5.5.1` |
| Python & `uv` | Installed | Python `3.14.3`, `uv 0.13.9` |
| Node.js & `npm` | Installed | Node `v24.22.0` |
| Java / Maven | Not used | Local JDK is `19.0.1` (`JAVA_HOME` unset); per Product Owner decision (`ADR-001`), backend uses **Python + FastAPI** instead of Java Spring Boot |

### Product Owner Decisions Captured for Step 1
1. **Stack (`ADR-001`):** Python **FastAPI modular monolith** + **Next.js (TypeScript, Tailwind CSS)**.
2. **Authentication (`ADR-002`):** Standard **`username` + `password`** authentication with Argon2 hashing and rotating JWT/refresh tokens, behind an extensible `AuthProvider` interface.
3. **AI Providers (`ADR-003`):** Environment-configurable provider interfaces (`AI_PROVIDER`, `EMBEDDING_PROVIDER`, `STT_PROVIDER`, `TTS_PROVIDER`), defaulting to **Gemini**, with a deterministic `mock` provider for automated tests.
4. **Scripture Corpus (`ADR-004`, `docs/content-sources/dataset-analysis.md`):** Locally stored, self-contained corpus in `database/seeds/bhagavad-gita/` (MIT multilingual 700-verse spine + pre-modern classical Sanskrit commentaries), with zero external runtime fetches.

---

## 2. Proposed Module Structure

Created incrementally as each phase begins (no empty placeholder packages):

```text
system-problem-solver/
├── README.md
├── .env.example
├── docker-compose.yml
├── database/
│   ├── README.md
│   └── migrations/
│       ├── 0001_foundation.sql           # Step 1 deliverable (users, refresh_tokens, preferences, audit)
│       ├── 0002_scripture_corpus.sql     # Phase 2 (scriptures, source_documents, chapters, verses, embeddings)
│       └── 0003_chat_lessons_memory.sql  # Phase 3-4 (conversations, messages, memories, lessons, bookmarks)
├── backend/                              # Phase 1+ FastAPI modular monolith
│   ├── pyproject.toml
│   ├── Dockerfile
│   ├── alembic/
│   ├── app/
│   │   ├── main.py
│   │   ├── core/                         # config, logging, request_id, rate_limit, security, db, storage
│   │   ├── modules/
│   │   │   ├── auth/                     # username/password login, register, refresh, logout, AuthProvider
│   │   │   ├── users/                    # profile, preferences
│   │   │   ├── scriptures/               # browse, search, admin source/verification APIs
│   │   │   ├── conversations/            # chats, messages, SSE streaming, citations
│   │   │   ├── lessons/                  # daily lessons, timezone resolution, progress
│   │   │   ├── memories/                 # user-controlled personal context CRUD
│   │   │   ├── voice/                    # STT/TTS endpoints with upload & retention guards
│   │   │   └── admin/                    # admin review, evaluations, audit logs
│   │   └── ai/                           # isolated AI orchestration behind typed contracts
│   │       ├── providers/                # Gemini, Mock, future OpenAI/Anthropic/STT/TTS adapters
│   │       ├── intent/                   # IntentClassifier + high-stakes detector
│   │       ├── context/                  # ContextAnalyzer + bounded memory assembler
│   │       ├── rag/                      # QueryPlanner, ScriptureRetriever (hybrid), PassageReranker
│   │       ├── generation/               # GroundedResponseGenerator, LanguageRenderer
│   │       ├── validation/               # CitationValidator (DB hydration), SafetyValidator
│   │       └── evaluation/               # benchmark runner & metrics
│   └── tests/
│       ├── unit/
│       ├── integration/
│       └── evaluation/
├── knowledge-ingestion/                  # Phase 2 offline/admin ingestion & validation pipeline
│   ├── parsers/                          # local_seed corpus parser
│   ├── normalizers/                      # NFC Unicode & prefix cleanup
│   ├── validators/                       # 700-verse completeness & missing-field reports
│   ├── embeddings/                       # batch idempotent embedding builder
│   └── tests/
├── frontend/                             # Phase 1+ Next.js App Router + Tailwind CSS
│   ├── Dockerfile
│   ├── package.json
│   ├── src/
│   │   ├── app/                          # routes: /, /talk, /lessons, /gita, /journey, /settings, /admin
│   │   ├── components/
│   │   ├── features/
│   │   └── lib/
│   └── tests/
└── docs/
    ├── architecture/
    │   ├── implementation-plan.md
    │   └── decisions/
    ├── api/
    │   ├── openapi.yaml
    │   └── ai-contracts.md
    ├── content-sources/
    │   └── dataset-analysis.md
    └── database/
        └── er-diagram.md
```

---

## 3. Architecture Diagram

```mermaid
flowchart TD
    U[User / Browser] --> FE[Next.js Web App]
    FE -->|REST + SSE /api/v1| API[FastAPI Modular Monolith]

    subgraph Backend [FastAPI Application]
        API --> AUTH[Auth & RBAC / Users]
        API --> CHAT[Conversations & Memory]
        API --> SCRIP[Scripture & Lessons API]
        API --> ADMIN[Admin & Audit]
        CHAT --> AI[AI Orchestration Module]
        AI --> RET[Hybrid Retriever & Reranker]
        AI --> VAL[Citation & Safety Validators]
        AI --> PROV[Provider Adapters]
    end

    AUTH --> DB[(PostgreSQL 16 + pgvector)]
    CHAT --> DB
    SCRIP --> DB
    ADMIN --> DB
    RET --> DB

    API --> REDIS[(Redis Cache & Rate Limits)]
    SCRIP --> OBJ[(RustFS / S3 Object Storage)]
    API --> OBJ

    PROV -->|AI_PROVIDER=gemini| GEM[Gemini LLM & Embeddings]
    PROV -->|STT/TTS configurable| VOICE[Speech Providers]
```

---

## 4. Step 1 Deliverable Artifacts Index

| # | Requirement (Section 20) | Deliverable File |
|---|---|---|
| 1 | Repository assessment | `docs/architecture/implementation-plan.md` (Section 1) |
| 2 | Proposed module structure | `docs/architecture/implementation-plan.md` (Section 2) |
| 3 | Architecture diagram | `docs/architecture/implementation-plan.md` (Section 3) |
| 4 | ER diagram | `docs/database/er-diagram.md` |
| 5 | Initial database migrations (foundation) | `database/migrations/0001_foundation.sql`, `database/README.md` |
| 6 | API contracts (FastAPI REST/SSE + AI schemas) | `docs/api/openapi.yaml`, `docs/api/ai-contracts.md` |
| 7 | Local Docker Compose setup | `docker-compose.yml` |
| 8 | `.env.example` (placeholders only) | `.env.example` |
| 9 | Prioritized task checklist + acceptance criteria | `docs/architecture/implementation-plan.md` (Section 5) |
| 10 | Product Owner approval decisions | `docs/architecture/implementation-plan.md` (Section 6) |
| + | Dual-dataset technical & license analysis | `docs/content-sources/dataset-analysis.md` |
| + | Architecture Decision Records | `docs/architecture/decisions/ADR-001..004` |

---

## 5. Prioritized Task Checklist & Acceptance Criteria

### Phase 1 — Foundation (Completed)
- [x] **P1.1** Initialize Git repository, `.gitignore`, CI workflow, and Python (`uv`) + Next.js (`npm`) project scaffolding.
  - *Acceptance:* Clean lint/format/test runners (`ruff`, `pytest`, `eslint`, `tsc`, `vitest`) configured and passing.
- [x] **P1.2** Verify PostgreSQL (`pgvector`), Redis, and S3-compatible storage (`rustfs`) boot cleanly via `docker compose up -d` and apply `0001_foundation.sql`.
  - *Acceptance:* `sps-postgres`, `sps-redis`, `sps-rustfs` are healthy, bucket `problem-solver-assets` initialized (`sps-rustfs-init` exit `0`), all 4 foundation tables created in PostgreSQL, and `/api/v1/health` reports `database: ok`, `redis: ok`.
- [x] **P1.3** Implement `username` + `password` auth (`register`, `login`, `refresh`, `logout`) with Argon2 hashing, JWT access tokens, rotating refresh tokens, and rate limiting.
  - *Acceptance:* Integration tests verify registration, duplicate-username `409`, invalid login `401`, token rotation, reuse revocation, logout, and `429` rate limit.
- [x] **P1.4** Implement `/users/me` and `/users/me/preferences` (`preferred_language`, `timezone`, `voice_*`, `memory_enabled`) + audit events.
  - *Acceptance:* Authenticated user can read/update profile and preferences; unauthorized access returns `401`; audit events verified in `audit_logs`.
- [x] **P1.5** Build minimal Next.js shell (Auth pages, Settings preferences page, navigation layout, AI identity notice, Devanagari font support).
  - *Acceptance:* `tsc`, `eslint`, `vitest`, and `next build` pass cleanly; live browser-to-Docker E2E check ready once Docker Desktop is running.

### Phase 2 — Scripture Knowledge Base & Ingestion (Completed)
- [x] **P2.1** Add `0002_scripture_corpus.sql` migration (`scriptures`, `source_documents`, `chapters`, `verses`, `translations`, `commentaries`, `concepts`, `verse_embeddings` with GIN & HNSW indexes).
- [x] **P2.2** Build idempotent ingestion pipeline in `knowledge-ingestion/` reading from the local seed corpus in `database/seeds/bhagavad-gita/`.
  - *Acceptance:* Re-running ingestion creates zero duplicates (18 chapters, 700 verses, 2,099 translations, 10,500 commentaries, 16 sources); structured report flags Ch. 17 v.28 missing Hinglish translation; all 700 verses pass completeness checks.
- [x] **P2.3** Build Admin source upload/review endpoints (`/admin/source-documents`, `/admin/verses/review`, `/admin/verses/{id}/verification`, `/admin/embeddings/rebuild`) with RBAC + audit logs.
- [x] **P2.4** Build Scripture Explorer APIs (`/scriptures`, `/chapters/{id}/verses`, `/verses/{id}`, `/scriptures/search`) and Next.js `/gita`, `/gita/verses/[id]`, `/admin` UI.
  - *Acceptance:* Unverified records are never returned to public/RAG endpoints; Sanskrit, IAST, translation, and source attribution render distinctly.

### Phase 3 — Grounded AI Chat & Evaluation (Completed)
- [x] **P3.1** Add conversation/message/source/summary tables (`0003_conversations.sql`) and CRUD APIs with strict IDOR ownership tests.
- [x] **P3.2** Implement `GeminiLLMProvider` + `MockLLMProvider` behind `LLMProvider` and `EmbeddingProvider` interfaces.
- [x] **P3.3** Implement hybrid retrieval (keyword + `pgvector` cosine similarity + concept expansion) and `CitationValidator` (DB hydration only, low-confidence abstention).
- [x] **P3.4** Implement `SafetyValidator` (high-stakes self-harm/crisis/medical/abuse escalation) and SSE streaming with partial-failure protection.
- [x] **P3.5** Build Next.js `/talk` chat UI (sidebar, streaming, stop/retry, verse cards, AI-explanation badge, identity disclosure).
- [x] **P3.6** Build 210-question evaluation benchmark and run baseline report via `/admin/ai/evaluations` & `/admin/ai/retrieval-debug`.

### Phase 4 — Daily Lessons, Bookmarks & Personal Memory (Completed)
- [x] **P4.1** Implement `daily_lessons`, `lesson_progress`, `bookmarks`, and `user_memories` APIs + timezone-aware `/lessons/today`.
- [x] **P4.2** Enforce memory opt-in/approval, `memory_enabled=false` prompt exclusion, and complete cache/summary purge on deletion.
- [x] **P4.3** Build Next.js `/`, `/lessons`, `/journey`, and memory controls in `/settings`.

### Phase 5 — Multilingual (EN/HI/SA) & Voice
- [ ] **P5.1** Complete English & Hindi UI localization + Devanagari/Sanskrit typography polish.
- [ ] **P5.2** Implement `STTProvider` and `TTSProvider` behind `/voice/transcribe` and `/voice/synthesize` with size/type validation, rate limits, and zero raw audio retention.
- [ ] **P5.3** Add mic input & audio playback controls with graceful fallback when browser/mic/provider fails.

### Phase 6 — Hardening & Production Readiness
- [ ] **P6.1** Security/IDOR/prompt-injection audit, dependency & container scans in CI.
- [ ] **P6.2** Automated backup/restore drill, structured JSON observability, alerts, and deployment runbook.

---

## 6. Decisions Status & Remaining Approvals

### Confirmed by Product Owner
1. **Stack (`ADR-001`):** Python FastAPI modular monolith + Next.js.
2. **Auth (`ADR-002`):** `username` + `password` with extensible `AuthProvider`.
3. **AI Providers (`ADR-003`):** General env-configured provider adapters (`AI_PROVIDER=gemini` default).
4. **Scripture Corpus (`ADR-004`):** Strict zero-copyright-risk local seed corpus stored in `database/seeds/bhagavad-gita/` (MIT multilingual 700-verse spine + pre-modern classical Sanskrit commentaries), with zero external runtime fetches.

### Remaining Decisions Before Phase 3–5
1. **Gemini Model & Embedding Dimension:** Confirm default Gemini models (`gemini-2.5-flash` for generation, `text-embedding-004` at `768` dimensions for `pgvector`) and confirm your Gemini API terms/data-retention policy.
2. **Personal Memory Approval Policy:** Confirm whether memories extracted from conversations require **explicit one-click user approval** before activation (`MEMORY_REQUIRE_USER_APPROVAL=true`, recommended) or are saved directly with edit/delete controls.
3. **Safety Crisis Resources:** Confirm the exact helpline numbers/links (e.g., India Tele-MANAS `14416` / `1800-891-4416`, `112`, and international fallback resources) to display in high-stakes safety responses.
4. **Voice Provider for Phase 5:** Confirm preferred STT/TTS provider (e.g., Gemini multimodal / Google Cloud Speech / browser Web Speech fallback).
5. **Optional `purohit` (1935) Inclusion:** Keep `purohit.et` excluded by default (safest globally) unless deployment is confirmed India-only.
