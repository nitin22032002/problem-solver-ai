# Database & Migrations

This directory holds SQL migrations and database documentation for **PostgreSQL 16 + pgvector**.

## Conventions

- Primary keys are `UUID` generated via `gen_random_uuid()`.
- All timestamps are stored in UTC (`TIMESTAMPTZ`).
- User timezone is stored separately in `user_preferences.timezone`.
- Migrations are numbered sequentially (`0001_foundation.sql`, `0002_scripture_corpus.sql`, etc.) and mounted into PostgreSQL `docker-entrypoint-initdb.d` for clean local initialization; Alembic in `backend/` tracks applied schema revisions in Phase 1+.

## Migrations

- `migrations/0001_foundation.sql`: Extensions (`pgcrypto`, `vector`), `users`, `refresh_tokens`, `user_preferences`, `audit_logs`, `set_updated_at()` trigger, and foundation indexes.
- `migrations/0002_scripture_corpus.sql`: `scriptures`, `source_documents`, `chapters`, `verses`, `translations`, `commentaries`, `concepts`, `verse_concepts`, `verse_embeddings` (pgvector 768-dim HNSW + GIN FTS indexes).
- `migrations/0003_conversations.sql`: `conversations`, `messages`, `message_sources`, `conversation_summaries`.

- `migrations/0004_lessons_bookmarks_memory.sql`: `daily_lessons`, `lesson_progress`, `bookmarks`, `user_memories`.

- `migrations/0005_security_encryption.sql`: Widens `conversations.title` to `TEXT` for per-user AES-256-GCM ciphertext storage.