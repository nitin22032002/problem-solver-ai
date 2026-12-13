-- System Problem Solver by Krishna
-- Migration 0005: Security & Encryption Support (Phase 5)
-- Widens conversations.title to TEXT to hold authenticated enc:v1 ciphertext cleanly.

ALTER TABLE conversations
    ALTER COLUMN title TYPE TEXT;
