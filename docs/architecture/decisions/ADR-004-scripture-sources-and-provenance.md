# ADR-004: Local Bhagavad Gita Corpus & Provenance Rules

- **Status:** Accepted
- **Date:** 2026-12-13

## Context

Section 7.1 prohibits runtime scraping or publishing unverified scripture with ambiguous copyright status. To guarantee offline reliability, fast ingestion, and zero runtime external fetches, the verified corpus is stored directly inside the repository under `database/seeds/bhagavad-gita/`.

## Decision

1. **Local Self-Contained Seed Corpus (`database/seeds/bhagavad-gita/`):**
   - Store all 18 chapters, 700 canonical verses (Sanskrit Devanagari, word-separated IAST, speaker, chapter summaries, and colophons), English/Hindi/Hinglish translations, and pre-modern classical Sanskrit commentaries locally as normalized UTF-8 JSON files (`sources.json`, `chapters.json`, `verses.json`, `translations.json`, `commentaries.json`).
   - Do not fetch scripture content from external repositories at runtime or ingestion time.
2. **Strict Zero-Copyright-Risk Boundary:**
   - The multilingual English/Hindi/Hinglish spine and explanations use an MIT-licensed local edition (`Local Curated Multilingual Edition`).
   - Additional commentaries are restricted strictly to pre-modern classical Sanskrit *bhāṣya* texts (`PublicDomain-Classical-Sanskrit`). All modern copyrighted trust/publisher editions and unattributed modern translations are excluded.

## Consequences

- **Positive:** Zero external runtime dependencies, zero copyright exposure, deterministic 700-verse validation, and clean `source_documents` provenance in PostgreSQL.
