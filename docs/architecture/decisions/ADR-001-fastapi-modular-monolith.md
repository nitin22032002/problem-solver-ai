# ADR-001: Python FastAPI Modular Monolith + Next.js Frontend

- **Status:** Accepted (Updated from initial Spring Boot + FastAPI proposal per Product Owner decision)
- **Date:** 2026-12-13

## Context

The initial specification proposed a Java 21+ Spring Boot core backend paired with a Python FastAPI AI service. Local environment inspection showed Python `3.14.3` and `uv` `0.13.9` are installed, while Java is `19.0.1` without `JAVA_HOME` configured. More importantly, Section 1.2 emphasizes an incremental modular monolith without premature cross-service complexity.

## Decision

Build the entire backend as a **Python + FastAPI modular monolith** (`backend/`) paired with a **Next.js (TypeScript + Tailwind CSS)** web frontend (`frontend/`).

Inside `backend/`, keep clear domain boundaries:
- **Application modules:** `auth`, `users`, `conversations`, `lessons`, `scriptures`, `memories`, `admin`, `audit`
- **AI modules (`backend/app/ai/`):** `intent`, `context`, `rag`, `llm`, `safety`, `voice`, `evaluation`

All AI modules interact with the core application layer through typed Pydantic contracts and dependency-injected interfaces, never bypassing user authorization or database verification rules.

## Consequences

- **Positive:** Single backend runtime and language; shared Pydantic v2 schemas and SQLAlchemy models; native async SSE streaming; faster local iteration; zero JVM toolchain friction.
- **Negative / Mitigations:** No Spring Security out of the box—mitigated by strict FastAPI dependency-based RBAC/ownership checks, Argon2 password hashing, Redis rate limiting, and comprehensive authorization tests on every user-owned resource.
- **Future path:** Because `backend/app/ai/` is isolated behind explicit request/response contracts, it can be extracted into a separate FastAPI deployment later if compute scaling requires it.
