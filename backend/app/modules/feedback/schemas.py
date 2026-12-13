from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

FeedbackCategory = Literal[
    "general",
    "guidance",
    "gita_reader",
    "audio",
    "bug",
    "feature",
]
FeedbackStatus = Literal["published", "reviewed", "hidden"]


class CreateFeedbackRequest(BaseModel):
    rating: int = Field(ge=1, le=5)
    category: FeedbackCategory = "general"
    title: str | None = Field(default=None, max_length=140)
    message: str = Field(min_length=5, max_length=2000)
    author_name: str | None = Field(default=None, max_length=80)
    page_context: str | None = Field(default=None, max_length=64)
    is_public: bool = True


class AdminUpdateFeedbackRequest(BaseModel):
    status: FeedbackStatus | None = None
    admin_note: str | None = Field(default=None, max_length=1000)


class FeedbackItem(BaseModel):
    id: UUID
    author_name: str
    rating: int
    category: FeedbackCategory
    title: str | None = None
    message: str
    page_context: str | None = None
    is_public: bool
    status: FeedbackStatus
    admin_note: str | None = None
    is_owner: bool = False
    created_at: datetime
    updated_at: datetime


class PublicFeedbackListResponse(BaseModel):
    average_rating: float
    total_reviews: int
    rating_counts: dict[str, int]
    items: list[FeedbackItem]
