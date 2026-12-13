from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

LanguageCode = Literal["en", "hi", "hinglish", "sa"]


class CreateConversationRequest(BaseModel):
    title: str | None = Field(default=None, max_length=200)
    language: LanguageCode = "en"


class UpdateConversationRequest(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    status: Literal["active", "archived"] | None = None

    @field_validator("title")
    @classmethod
    def clean_title(cls, v: str | None) -> str | None:
        if v is None:
            return None
        stripped = v.strip()
        if not stripped:
            raise ValueError("title cannot be blank")
        return stripped


class ConversationItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    title: str
    status: Literal["active", "archived"]
    language: str
    created_at: datetime
    updated_at: datetime
    last_message_at: datetime | None = None


class PaginatedConversations(BaseModel):
    items: list[ConversationItem]
    total: int
    limit: int
    offset: int


class CreateMessageRequest(BaseModel):
    content: str = Field(min_length=1, max_length=4000)
    language: LanguageCode | None = None
    stream: bool = True

    @field_validator("content")
    @classmethod
    def strip_content(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("content cannot be blank")
        return cleaned


class ScriptureReferenceCard(BaseModel):
    verse_id: UUID
    reference: str
    speaker: str | None = None
    sanskrit_text: str
    transliteration: str | None = None
    translation: str | None = None
    translation_source: str | None = None
    relevance_explanation: str | None = None


class MessageItem(BaseModel):
    id: UUID
    conversation_id: UUID
    role: Literal["user", "assistant", "system"]
    content: str
    structured_payload: dict[str, Any] | None = None
    scripture_references: list[ScriptureReferenceCard] = Field(default_factory=list)
    language: str
    status: Literal["pending", "completed", "failed"]
    model_version: str | None = None
    prompt_version: str | None = None
    created_at: datetime


class PaginatedMessages(BaseModel):
    items: list[MessageItem]
    total: int
    limit: int
    offset: int
