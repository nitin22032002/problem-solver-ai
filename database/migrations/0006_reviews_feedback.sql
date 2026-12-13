-- System Problem Solver by Krishna
-- Migration 0006: User Reviews & Feedback

CREATE TABLE IF NOT EXISTS user_feedback (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    author_name VARCHAR(80) NOT NULL DEFAULT 'Anonymous Seeker',
    rating SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
    category VARCHAR(32) NOT NULL DEFAULT 'general'
        CHECK (category IN ('general', 'guidance', 'gita_reader', 'audio', 'bug', 'feature')),
    title VARCHAR(140),
    message TEXT NOT NULL,
    page_context VARCHAR(64),
    is_public BOOLEAN NOT NULL DEFAULT TRUE,
    status VARCHAR(24) NOT NULL DEFAULT 'published'
        CHECK (status IN ('published', 'reviewed', 'hidden')),
    admin_note TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_feedback_public_created
    ON user_feedback (is_public, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_feedback_user_created
    ON user_feedback (user_id, created_at DESC);
