-- ============================================================================
-- Migration 0002: Scripture Corpus, Source Provenance, Concepts & Embeddings
-- Target: PostgreSQL 16+ with pgvector
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Scriptures (e.g., Bhagavad Gita)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS scriptures (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(160) NOT NULL,
    canonical_identifier VARCHAR(64) NOT NULL,
    primary_language VARCHAR(16) NOT NULL DEFAULT 'sa',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_scriptures_canonical_identifier
    ON scriptures (canonical_identifier);

-- ----------------------------------------------------------------------------
-- Source Documents (provenance, translator, edition, license tracking)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS source_documents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    scripture_id UUID NOT NULL REFERENCES scriptures(id) ON DELETE CASCADE,
    title VARCHAR(255) NOT NULL,
    author_or_translator VARCHAR(255) NOT NULL,
    publisher VARCHAR(255) NULL,
    edition VARCHAR(120) NULL,
    language VARCHAR(16) NOT NULL,
    license_type VARCHAR(64) NOT NULL,
    license_details TEXT NOT NULL,
    source_url TEXT NULL,
    file_object_key TEXT NULL,
    checksum VARCHAR(128) NOT NULL,
    ingestion_status VARCHAR(32) NOT NULL DEFAULT 'pending'
        CHECK (ingestion_status IN ('pending', 'ingested', 'failed')),
    verification_status VARCHAR(32) NOT NULL DEFAULT 'needs_review'
        CHECK (verification_status IN ('draft', 'needs_review', 'verified', 'rejected')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_source_documents_checksum_author
    ON source_documents (scripture_id, checksum, author_or_translator, language);

CREATE TRIGGER trg_source_documents_updated_at
    BEFORE UPDATE ON source_documents
    FOR EACH ROW
    EXECUTE FUNCTION set_updated_at();

-- ----------------------------------------------------------------------------
-- Chapters
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS chapters (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    scripture_id UUID NOT NULL REFERENCES scriptures(id) ON DELETE CASCADE,
    chapter_number INTEGER NOT NULL CHECK (chapter_number > 0),
    title_sanskrit TEXT NULL,
    title_iast TEXT NULL,
    localized_titles JSONB NOT NULL DEFAULT '{}'::jsonb,
    localized_summaries JSONB NOT NULL DEFAULT '{}'::jsonb,
    colophon JSONB NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_chapters_scripture_number
    ON chapters (scripture_id, chapter_number);

CREATE TRIGGER trg_chapters_updated_at
    BEFORE UPDATE ON chapters
    FOR EACH ROW
    EXECUTE FUNCTION set_updated_at();

-- ----------------------------------------------------------------------------
-- Verses (canonical Sanskrit + transliteration)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS verses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    chapter_id UUID NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
    verse_number INTEGER NOT NULL CHECK (verse_number > 0),
    global_verse_number INTEGER NULL CHECK (global_verse_number > 0),
    speaker VARCHAR(120) NULL,
    sanskrit_text TEXT NOT NULL,
    transliteration TEXT NULL,
    text_status VARCHAR(32) NOT NULL DEFAULT 'needs_review'
        CHECK (text_status IN ('draft', 'needs_review', 'verified', 'rejected')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_verses_chapter_number
    ON verses (chapter_id, verse_number);

CREATE INDEX IF NOT EXISTS ix_verses_status
    ON verses (text_status);

CREATE INDEX IF NOT EXISTS ix_verses_fts
    ON verses USING GIN (to_tsvector('simple', COALESCE(sanskrit_text, '') || ' ' || COALESCE(transliteration, '')));

CREATE TRIGGER trg_verses_updated_at
    BEFORE UPDATE ON verses
    FOR EACH ROW
    EXECUTE FUNCTION set_updated_at();

-- ----------------------------------------------------------------------------
-- Translations (strictly separated from Sanskrit & linked to source_documents)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS translations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    verse_id UUID NOT NULL REFERENCES verses(id) ON DELETE CASCADE,
    source_document_id UUID NOT NULL REFERENCES source_documents(id) ON DELETE CASCADE,
    language VARCHAR(16) NOT NULL CHECK (language IN ('en', 'hi', 'hinglish', 'sa')),
    translation_text TEXT NOT NULL,
    verification_status VARCHAR(32) NOT NULL DEFAULT 'needs_review'
        CHECK (verification_status IN ('draft', 'needs_review', 'verified', 'rejected')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_translations_verse_source_lang
    ON translations (verse_id, source_document_id, language);

CREATE INDEX IF NOT EXISTS ix_translations_status_lang
    ON translations (verification_status, language);

CREATE INDEX IF NOT EXISTS ix_translations_fts
    ON translations USING GIN (to_tsvector('simple', translation_text));

CREATE TRIGGER trg_translations_updated_at
    BEFORE UPDATE ON translations
    FOR EACH ROW
    EXECUTE FUNCTION set_updated_at();

-- ----------------------------------------------------------------------------
-- Commentaries & Explanations (clearly separated from canonical verse text)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS commentaries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    verse_id UUID NULL REFERENCES verses(id) ON DELETE CASCADE,
    source_document_id UUID NOT NULL REFERENCES source_documents(id) ON DELETE CASCADE,
    language VARCHAR(16) NOT NULL CHECK (language IN ('en', 'hi', 'hinglish', 'sa')),
    commentary_text TEXT NOT NULL,
    verification_status VARCHAR(32) NOT NULL DEFAULT 'needs_review'
        CHECK (verification_status IN ('draft', 'needs_review', 'verified', 'rejected')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_commentaries_verse_source_lang
    ON commentaries (verse_id, source_document_id, language)
    WHERE verse_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS ix_commentaries_fts
    ON commentaries USING GIN (to_tsvector('simple', commentary_text));

CREATE TRIGGER trg_commentaries_updated_at
    BEFORE UPDATE ON commentaries
    FOR EACH ROW
    EXECUTE FUNCTION set_updated_at();

-- ----------------------------------------------------------------------------
-- Concepts & Verse Concept Links
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS concepts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    canonical_name VARCHAR(120) NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    language_neutral_key VARCHAR(80) NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_concepts_key
    ON concepts (language_neutral_key);

CREATE TABLE IF NOT EXISTS verse_concepts (
    verse_id UUID NOT NULL REFERENCES verses(id) ON DELETE CASCADE,
    concept_id UUID NOT NULL REFERENCES concepts(id) ON DELETE CASCADE,
    relationship_type VARCHAR(48) NOT NULL DEFAULT 'teaches',
    review_status VARCHAR(32) NOT NULL DEFAULT 'needs_review'
        CHECK (review_status IN ('draft', 'needs_review', 'verified', 'rejected')),
    PRIMARY KEY (verse_id, concept_id)
);

-- ----------------------------------------------------------------------------
-- Verse Embeddings (pgvector 768-dim default; configurable via rebuild)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS verse_embeddings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    verse_id UUID NOT NULL REFERENCES verses(id) ON DELETE CASCADE,
    source_text_type VARCHAR(32) NOT NULL
        CHECK (source_text_type IN ('sanskrit', 'translation', 'commentary', 'curated_summary')),
    language VARCHAR(16) NOT NULL,
    embedding vector(768) NOT NULL,
    embedding_model VARCHAR(120) NOT NULL,
    embedding_version VARCHAR(64) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_verse_embeddings_key
    ON verse_embeddings (verse_id, source_text_type, language, embedding_model, embedding_version);

CREATE INDEX IF NOT EXISTS ix_verse_embeddings_hnsw
    ON verse_embeddings USING hnsw (embedding vector_cosine_ops);
