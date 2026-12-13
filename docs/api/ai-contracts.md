# Internal AI Orchestration & Streaming Contracts

These contracts define the boundary between the FastAPI application layer (`conversations`, `scriptures`, `memories`) and the internal AI pipeline (`backend/app/ai/`). They are written as typed Pydantic v2 models so `backend/app/ai/` can later be extracted into a separate service without changing core business logic.

---

## 1. AI Pipeline Request (`AIGenerationRequest`)

Built exclusively by the authenticated backend after verifying conversation ownership and user memory settings:

```json
{
  "request_id": "uuid",
  "user_id": "uuid",
  "conversation_id": "uuid",
  "response_language": "en",
  "user_message": "I am afraid to leave my current job because I don't know whether I will succeed somewhere else.",
  "recent_messages": [
    { "role": "user", "content": "..." },
    { "role": "assistant", "content": "..." }
  ],
  "conversation_summary": "Optional concise summary of earlier turns.",
  "authorized_memories": [
    { "memory_type": "goal", "content": "Exploring a calmer career transition." }
  ]
}
```

**Security invariant:** `authorized_memories` is always `[]` when `user_preferences.memory_enabled` is `false`.

---

## 2. Retrieval Evidence Contract (`RetrievalResult`)

```json
{
  "query_language": "en",
  "detected_intent": "career_uncertainty",
  "high_stakes_signal": "none",
  "concepts": ["duty", "action", "attachment_to_outcomes"],
  "candidates": [
    {
      "verse_id": "uuid",
      "reference": "2.47",
      "score": 0.84,
      "source_document_id": "uuid",
      "sanskrit_text": "Verified Sanskrit text from database",
      "transliteration": "Verified IAST from database",
      "translation": "Verified translation from database",
      "translation_source": "Source title, author, edition",
      "context_summary": "Short chapter/dialogue context"
    }
  ]
}
```

---

## 3. Structured Assistant Output (`GroundedAssistantResponse`)

The LLM produces reasoning and `selected_verse_ids` + `relevance_explanation`. **CitationValidator** verifies every `verse_id` against the retrieved verified database records and **hydrates** `sanskrit_text`, `transliteration`, `translation`, and `translation_source` directly from PostgreSQL—never trusting LLM-generated verse text.

```json
{
  "language": "en",
  "acknowledgement": "Short empathetic acknowledgement.",
  "understanding": "Concise restatement of the user's situation.",
  "teaching": {
    "text": "Explanation grounded in the retrieved passage(s), or careful general guidance if no passage applies strongly.",
    "is_ai_interpretation": true
  },
  "practical_guidance": [
    "Realistic, actionable step 1.",
    "Realistic, actionable step 2."
  ],
  "reflection_question": "One optional reflection question.",
  "scripture_references": [
    {
      "verse_id": "uuid",
      "reference": "2.47",
      "sanskrit_text": "Hydrated from verified database record",
      "transliteration": "Hydrated from verified database record",
      "translation": "Hydrated from verified database record",
      "translation_source": "Hydrated from source_documents",
      "relevance_explanation": "Why this passage relates to the situation."
    }
  ],
  "safety": {
    "requires_real_world_support": false,
    "category": "none",
    "message": null
  },
  "metadata": {
    "provider": "gemini",
    "model_version": "gemini-2.5-flash",
    "prompt_version": "v1.0.0"
  }
}
```

---

## 4. Server-Sent Events (SSE) Streaming Protocol

`POST /api/v1/conversations/{id}/messages` with `stream: true` emits newline-delimited SSE events:

| Event | Payload | Purpose |
|---|---|---|
| `meta` | `{ "user_message_id": "uuid", "assistant_message_id": "uuid", "request_id": "uuid" }` | Sent immediately after user message persistence and pending assistant placeholder creation |
| `delta` | `{ "section": "teaching", "text": "..." }` | Incremental text chunk for responsive UI rendering |
| `citations` | `{ "scripture_references": [...] }` | Database-hydrated, verified verse reference cards |
| `safety` | `{ "requires_real_world_support": true, "message": "..." }` | Emitted if high-stakes safety escalation triggers |
| `done` | `{ "message": { ...full persisted MessageItem... } }` | Final completed assistant message |
| `error` | `{ "code": "...", "message": "...", "retryable": true }` | Safe error event; partial text is never marked `completed` |

**Disconnect / Retry Guarantee:** Partial streamed tokens are never saved with `status = 'completed'`. On failure or client disconnect before completion, the assistant message remains `failed` (or is cleanly finalized on the server if generation succeeded) so retrying never produces duplicate completed turns.
