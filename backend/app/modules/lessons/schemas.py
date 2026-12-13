from datetime import date, datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

LanguageCode = Literal["en", "hi", "sa", "hinglish"]
LessonStatus = Literal["draft", "published", "archived"]


class LessonVersePayload(BaseModel):
    verse_id: UUID
    reference: str
    speaker: str | None = None
    sanskrit_text: str
    transliteration: str | None = None
    translation: str | None = None
    translation_source: str | None = None


class DailyLessonItem(BaseModel):
    id: UUID
    lesson_date: date
    language: str
    verse_id: UUID
    title: str
    explanation: str
    real_life_example: str
    practical_action: str
    reflection_question: str
    status: LessonStatus
    completed: bool = False
    completed_at: datetime | None = None
    verse: LessonVersePayload
    created_at: datetime


class PaginatedLessons(BaseModel):
    items: list[DailyLessonItem]
    total: int
    limit: int
    offset: int


class LessonCompletionResponse(BaseModel):
    lesson_id: UUID
    status: Literal["completed"] = "completed"
    completed_at: datetime


class LessonProgressEntry(BaseModel):
    lesson_id: UUID
    lesson_date: date
    language: str
    title: str
    verse_reference: str
    status: Literal["completed"]
    completed_at: datetime


class UserLessonProgressSummary(BaseModel):
    total_completed: int
    current_streak_days: int
    items: list[LessonProgressEntry]


class CreateBookmarkRequest(BaseModel):
    verse_id: UUID
    note: str | None = Field(default=None, max_length=1000)

    @field_validator("note")
    @classmethod
    def clean_note(cls, v: str | None) -> str | None:
        if v is None:
            return None
        stripped = v.strip()
        return stripped or None


class BookmarkItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    verse_id: UUID
    reference: str
    speaker: str | None = None
    sanskrit_text: str
    transliteration: str | None = None
    translation: str | None = None
    translation_source: str | None = None
    note: str | None = None
    created_at: datetime


class AdminCreateLessonRequest(BaseModel):
    lesson_date: date
    language: LanguageCode = "en"
    verse_id: UUID
    title: str = Field(min_length=3, max_length=200)
    explanation: str = Field(min_length=10, max_length=4000)
    real_life_example: str = Field(min_length=5, max_length=2000)
    practical_action: str = Field(min_length=5, max_length=2000)
    reflection_question: str = Field(min_length=5, max_length=1000)
    status: LessonStatus = "draft"


class AdminUpdateLessonRequest(BaseModel):
    title: str | None = Field(default=None, min_length=3, max_length=200)
    explanation: str | None = Field(default=None, min_length=10, max_length=4000)
    real_life_example: str | None = Field(default=None, min_length=5, max_length=2000)
    practical_action: str | None = Field(default=None, min_length=5, max_length=2000)
    reflection_question: str | None = Field(default=None, min_length=5, max_length=1000)
    verse_id: UUID | None = None


class AdminPublishLessonRequest(BaseModel):
    status: LessonStatus = "published"
