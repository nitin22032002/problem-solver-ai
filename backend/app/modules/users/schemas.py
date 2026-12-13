from datetime import datetime
from typing import Literal
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator


def validate_iana_timezone(value: str) -> str:
    cleaned = value.strip()
    try:
        ZoneInfo(cleaned)
    except ZoneInfoNotFoundError as exc:
        raise ValueError(f"Unknown IANA timezone: {cleaned}") from exc
    return cleaned


class UserProfile(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    username: str
    email: str | None = None
    display_name: str
    role: Literal["user", "admin"]
    status: Literal["active", "disabled"]
    created_at: datetime


class UpdateUserProfileRequest(BaseModel):
    display_name: str | None = Field(default=None, min_length=1, max_length=120)
    email: EmailStr | None = None

    @field_validator("display_name")
    @classmethod
    def strip_display_name(cls, v: str | None) -> str | None:
        if v is None:
            return None
        stripped = v.strip()
        if not stripped:
            raise ValueError("display_name cannot be blank")
        return stripped


class UserPreferencesSchema(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    preferred_language: Literal["en", "hi", "sa", "hinglish"]
    timezone: str
    voice_input_enabled: bool
    voice_output_enabled: bool
    memory_enabled: bool


class UpdateUserPreferencesRequest(BaseModel):
    preferred_language: Literal["en", "hi", "sa", "hinglish"] | None = None
    timezone: str | None = Field(default=None, min_length=1, max_length=64)
    voice_input_enabled: bool | None = None
    voice_output_enabled: bool | None = None
    memory_enabled: bool | None = None

    @field_validator("timezone")
    @classmethod
    def check_timezone(cls, v: str | None) -> str | None:
        if v is None:
            return None
        return validate_iana_timezone(v)
