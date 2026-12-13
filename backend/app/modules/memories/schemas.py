from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

MemoryType = Literal["preference", "goal", "ongoing_context"]


class CreateMemoryRequest(BaseModel):
    memory_type: MemoryType = "goal"
    content: str = Field(min_length=1, max_length=500)
    source_conversation_id: UUID | None = None
    user_approved: bool | None = None
    expires_at: datetime | None = None

    @field_validator("content")
    @classmethod
    def clean_content(cls, v: str) -> str:
        stripped = v.strip()
        if not stripped:
            raise ValueError("content cannot be blank")
        return stripped


class UpdateMemoryRequest(BaseModel):
    memory_type: MemoryType | None = None
    content: str | None = Field(default=None, min_length=1, max_length=500)
    user_approved: bool | None = None
    expires_at: datetime | None = None

    @field_validator("content")
    @classmethod
    def clean_content(cls, v: str | None) -> str | None:
        if v is None:
            return None
        stripped = v.strip()
        if not stripped:
            raise ValueError("content cannot be blank")
        return stripped


class MemorySettingsRequest(BaseModel):
    memory_enabled: bool


class MemorySettingsResponse(BaseModel):
    memory_enabled: bool


class UserMemoryItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    memory_type: MemoryType
    content: str
    source_conversation_id: UUID | None = None
    user_approved: bool
    expires_at: datetime | None = None
    created_at: datetime
    updated_at: datetime
