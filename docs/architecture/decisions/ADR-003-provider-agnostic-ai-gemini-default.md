# ADR-003: Environment-Configurable AI & Voice Providers (Gemini Default)

- **Status:** Accepted
- **Date:** 2026-12-13

## Context

Section 18.10 and Section 19 require the system not to couple to a single LLM, embedding, reranking, or voice provider. The Product Owner specified keeping providers general and configurable via `.env`, defaulting primarily to **Gemini**.

## Decision

1. Define clean abstract interfaces in `backend/app/ai/providers/`:
   - `LLMProvider` (chat + structured JSON generation + streaming)
   - `EmbeddingProvider` (batch + query embeddings)
   - `RerankerProvider` (optional candidate reranking)
   - `STTProvider` and `TTSProvider` (speech-to-text and text-to-speech)
2. Drive selection via environment variables (`AI_PROVIDER=gemini`, `EMBEDDING_PROVIDER=gemini`, `RERANKER_PROVIDER=none`, `STT_PROVIDER=mock`, `TTS_PROVIDER=mock`).
3. Implement `GeminiProvider` as the primary production adapter and `MockAIProvider` for deterministic offline unit/integration tests and CI.
4. Store `embedding_model`, `embedding_version`, and `prompt_version` alongside generated embeddings and AI response metadata so model upgrades never silently mix incompatible vector spaces.

## Consequences

- **Positive:** Changing models or providers requires only environment config (or adding an adapter) without modifying RAG, safety, or chat business logic.
- **Important constraint:** Changing `EMBEDDING_DIMENSIONS` requires re-indexing/rebuilding `verse_embeddings` (supported via the admin rebuild endpoint).
