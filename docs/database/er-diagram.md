# Entity-Relationship Diagram & Data Model Notes

All tables use `UUID` primary keys (`gen_random_uuid()`) and UTC `TIMESTAMPTZ` columns. User timezone is stored separately in `user_preferences.timezone` for timezone-aware daily lessons.

```mermaid
erDiagram
    users ||--|| user_preferences : has
    users ||--o{ refresh_tokens : holds
    users ||--o{ conversations : owns
    users ||--o{ user_memories : controls
    users ||--o{ lesson_progress : tracks
    users ||--o{ bookmarks : saves
    users ||--o{ audit_logs : triggers

    conversations ||--o{ messages : contains
    conversations ||--o{ conversation_summaries : summarized_by
    messages ||--o{ message_sources : cites

    scriptures ||--o{ source_documents : sourced_from
    scriptures ||--o{ chapters : divided_into
    chapters ||--o{ verses : contains
    verses ||--o{ translations : translated_in
    verses ||--o{ commentaries : explained_in
    verses ||--o{ verse_concepts : tagged_with
    verses ||--o{ verse_embeddings : embedded_as
    verses ||--o{ message_sources : referenced_in
    verses ||--o{ daily_lessons : featured_in
    verses ||--o{ bookmarks : bookmarked_in

    source_documents ||--o{ translations : provides
    source_documents ||--o{ commentaries : provides
    source_documents ||--o{ message_sources : attributed_via
    concepts ||--o{ verse_concepts : classifies
    daily_lessons ||--o{ lesson_progress : completed_via

    users {
        uuid id PK
        string username UK
        string email UK "nullable"
        string password_hash "nullable for external IdP"
        string auth_provider "default local_password"
        string display_name
        string role "user | admin"
        string status "active | disabled"
        timestamptz created_at
        timestamptz updated_at
    }

    refresh_tokens {
        uuid id PK
        uuid user_id FK
        string token_hash UK
        timestamptz expires_at
        timestamptz revoked_at "nullable"
        timestamptz created_at
    }

    user_preferences {
        uuid user_id PK,FK
        string preferred_language "en | hi | sa | hinglish"
        string timezone "e.g. Asia/Kolkata"
        boolean voice_input_enabled
        boolean voice_output_enabled
        boolean memory_enabled
        timestamptz created_at
        timestamptz updated_at
    }

    conversations {
        uuid id PK
        uuid user_id FK
        string title
        string status "active | archived"
        string language
        timestamptz created_at
        timestamptz updated_at
        timestamptz last_message_at
    }

    messages {
        uuid id PK
        uuid conversation_id FK
        string role "user | assistant | system"
        text content
        jsonb structured_payload "nullable"
        string language
        string status "pending | completed | failed"
        string model_version "nullable"
        string prompt_version "nullable"
        timestamptz created_at
        timestamptz updated_at
    }

    message_sources {
        uuid id PK
        uuid message_id FK
        uuid verse_id FK
        uuid source_document_id FK "nullable"
        float relevance_score "nullable"
        int display_order
        timestamptz created_at
    }

    conversation_summaries {
        uuid id PK
        uuid conversation_id FK
        text summary
        uuid through_message_id FK
        timestamptz created_at
        timestamptz updated_at
    }

    user_memories {
        uuid id PK
        uuid user_id FK
        string memory_type "preference | goal | ongoing_context"
        text content
        uuid source_conversation_id FK "nullable"
        boolean user_approved
        timestamptz expires_at "nullable"
        timestamptz created_at
        timestamptz updated_at
    }

    scriptures {
        uuid id PK
        string name
        string canonical_identifier UK
        string primary_language
        timestamptz created_at
    }

    source_documents {
        uuid id PK
        uuid scripture_id FK
        string title
        string author_or_translator
        string publisher
        string edition
        string language
        string license_type
        text license_details
        string source_url "nullable"
        string file_object_key "nullable"
        string checksum
        string ingestion_status
        string verification_status
        timestamptz created_at
        timestamptz updated_at
    }

    chapters {
        uuid id PK
        uuid scripture_id FK
        int chapter_number
        string title_sanskrit "nullable"
        string title_iast "nullable"
        jsonb localized_titles
        jsonb localized_summaries
        jsonb colophon "nullable"
    }

    verses {
        uuid id PK
        uuid chapter_id FK
        int verse_number
        int global_verse_number "nullable"
        string speaker "nullable"
        text sanskrit_text
        text transliteration "nullable"
        string text_status "draft | needs_review | verified | rejected"
    }

    translations {
        uuid id PK
        uuid verse_id FK
        uuid source_document_id FK
        string language
        text translation_text
        string verification_status
    }

    commentaries {
        uuid id PK
        uuid verse_id FK "nullable"
        uuid source_document_id FK
        string language
        text commentary_text
        string verification_status
    }

    concepts {
        uuid id PK
        string canonical_name
        text description
        string language_neutral_key UK
    }

    verse_concepts {
        uuid verse_id PK,FK
        uuid concept_id PK,FK
        string relationship_type
        string review_status
    }

    verse_embeddings {
        uuid id PK
        uuid verse_id FK
        string source_text_type "sanskrit | translation | commentary | curated_summary"
        string language
        vector embedding "pgvector"
        string embedding_model
        string embedding_version
        timestamptz created_at
    }

    daily_lessons {
        uuid id PK
        date lesson_date
        string language
        uuid verse_id FK
        string title
        text explanation
        text real_life_example
        text practical_action
        text reflection_question
        string status "draft | published | archived"
        timestamptz created_at
    }

    lesson_progress {
        uuid id PK
        uuid user_id FK
        uuid lesson_id FK
        string status "completed"
        timestamptz completed_at
    }

    bookmarks {
        uuid id PK
        uuid user_id FK
        uuid verse_id FK
        timestamptz created_at
    }

    audit_logs {
        uuid id PK
        uuid actor_user_id FK "nullable"
        string action
        string target_type
        string target_id "nullable"
        jsonb metadata
        string request_id "nullable"
        timestamptz created_at
    }
```

## Key Indexing & Integrity Decisions

1. **Case-insensitive `username` uniqueness:** Enforce `UNIQUE (LOWER(username))` so `Arjuna` and `arjuna` cannot collide.
2. **Cascade & privacy deletion:** Deleting a user cascades to `refresh_tokens`, `user_preferences`, `user_memories`, `bookmarks`, `lesson_progress`, and `conversations`; `audit_logs.actor_user_id` uses `ON DELETE SET NULL` to preserve operational audit history without PII.
3. **Full-text + Vector retrieval:** Phase 2 migrations will add GIN `tsvector` indexes on `translations.translation_text` / `verses.transliteration` and HNSW `pgvector` index (`vector_cosine_ops`) on `verse_embeddings.embedding`.
4. **Canonical constraints:**
   - `UNIQUE (scripture_id, chapter_number)` on `chapters`
   - `UNIQUE (chapter_id, verse_number)` on `verses`
   - `UNIQUE (verse_id, source_document_id, language)` on `translations`
   - `UNIQUE (lesson_date, language)` on `daily_lessons`
   - `UNIQUE (user_id, lesson_id)` on `lesson_progress`
   - `UNIQUE (user_id, verse_id)` on `bookmarks`
