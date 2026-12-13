-- System Problem Solver by Krishna
-- Migration 0004: Daily Lessons, Lesson Progress, Bookmarks, and User Memories (Phase 4)
-- Requires: 0001_foundation.sql, 0002_scripture_corpus.sql, 0003_conversations.sql

CREATE TABLE IF NOT EXISTS daily_lessons (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    lesson_date DATE NOT NULL,
    language VARCHAR(16) NOT NULL
        CHECK (language IN ('en', 'hi', 'sa', 'hinglish')),
    verse_id UUID NOT NULL REFERENCES verses(id) ON DELETE RESTRICT,
    title TEXT NOT NULL,
    explanation TEXT NOT NULL,
    real_life_example TEXT NOT NULL,
    practical_action TEXT NOT NULL,
    reflection_question TEXT NOT NULL,
    status VARCHAR(24) NOT NULL DEFAULT 'draft'
        CHECK (status IN ('draft', 'published', 'archived')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_daily_lessons_date_lang UNIQUE (lesson_date, language)
);

CREATE INDEX IF NOT EXISTS idx_daily_lessons_status_date
    ON daily_lessons (status, lesson_date DESC);

CREATE TABLE IF NOT EXISTS lesson_progress (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    lesson_id UUID NOT NULL REFERENCES daily_lessons(id) ON DELETE CASCADE,
    status VARCHAR(24) NOT NULL DEFAULT 'completed'
        CHECK (status IN ('completed')),
    completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_lesson_progress_user_lesson UNIQUE (user_id, lesson_id)
);

CREATE INDEX IF NOT EXISTS idx_lesson_progress_user_completed
    ON lesson_progress (user_id, completed_at DESC);

CREATE TABLE IF NOT EXISTS bookmarks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    verse_id UUID NOT NULL REFERENCES verses(id) ON DELETE CASCADE,
    note TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_bookmarks_user_verse UNIQUE (user_id, verse_id)
);

CREATE INDEX IF NOT EXISTS idx_bookmarks_user_created
    ON bookmarks (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS user_memories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    memory_type VARCHAR(32) NOT NULL
        CHECK (memory_type IN ('preference', 'goal', 'ongoing_context')),
    content TEXT NOT NULL,
    source_conversation_id UUID NULL REFERENCES conversations(id) ON DELETE SET NULL,
    user_approved BOOLEAN NOT NULL DEFAULT FALSE,
    expires_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_memories_user_approved
    ON user_memories (user_id, user_approved, created_at DESC);

DROP TRIGGER IF EXISTS trg_daily_lessons_updated_at ON daily_lessons;
CREATE TRIGGER trg_daily_lessons_updated_at
BEFORE UPDATE ON daily_lessons
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_user_memories_updated_at ON user_memories;
CREATE TRIGGER trg_user_memories_updated_at
BEFORE UPDATE ON user_memories
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
