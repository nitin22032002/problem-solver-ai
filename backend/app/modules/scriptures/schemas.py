from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

VerificationStatus = Literal["draft", "needs_review", "verified", "rejected"]
LanguageCode = Literal["en", "hi", "hinglish", "sa"]


class ScriptureItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    canonical_identifier: str
    primary_language: str


class ChapterItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    scripture_id: UUID
    chapter_number: int
    title_sanskrit: str | None = None
    title_iast: str | None = None
    localized_titles: dict[str, Any] = Field(default_factory=dict)
    localized_summaries: dict[str, Any] = Field(default_factory=dict)
    colophon: dict[str, Any] | None = None
    verse_count: int = 0


class SourceAttribution(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    title: str
    author_or_translator: str
    publisher: str | None = None
    edition: str | None = None
    language: str
    license_type: str


class TranslationItem(BaseModel):
    id: UUID
    language: str
    translation_text: str
    verification_status: str
    source: SourceAttribution


class CommentaryItem(BaseModel):
    id: UUID
    language: str
    commentary_text: str
    verification_status: str
    source: SourceAttribution


class VerseSummaryItem(BaseModel):
    id: UUID
    chapter_id: UUID
    chapter_number: int
    verse_number: int
    global_verse_number: int | None = None
    reference: str
    speaker: str | None = None
    sanskrit_text: str
    transliteration: str | None = None
    primary_translation: str | None = None
    primary_translation_source: str | None = None


class VerseDetailResponse(BaseModel):
    id: UUID
    chapter_id: UUID
    chapter_number: int
    verse_number: int
    global_verse_number: int | None = None
    reference: str
    speaker: str | None = None
    sanskrit_text: str
    transliteration: str | None = None
    text_status: str
    translations: list[TranslationItem] = Field(default_factory=list)
    commentaries: list[CommentaryItem] = Field(default_factory=list)


class SearchResultItem(BaseModel):
    verse_id: UUID
    chapter_number: int
    verse_number: int
    reference: str
    speaker: str | None = None
    sanskrit_text: str
    transliteration: str | None = None
    matched_translation: str | None = None
    translation_source: str | None = None
    match_type: Literal["reference", "keyword", "hybrid"]
    score: float


class SearchResponse(BaseModel):
    query: str
    language: str
    total: int
    results: list[SearchResultItem]


class SourceDocumentItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    scripture_id: UUID
    title: str
    author_or_translator: str
    publisher: str | None = None
    edition: str | None = None
    language: str
    license_type: str
    license_details: str
    source_url: str | None = None
    file_object_key: str | None = None
    checksum: str
    ingestion_status: str
    verification_status: str
    created_at: datetime


class CreateSourceDocumentRequest(BaseModel):
    scripture_identifier: str = "bhagavad_gita"
    title: str = Field(min_length=1, max_length=255)
    author_or_translator: str = Field(min_length=1, max_length=255)
    publisher: str | None = Field(default=None, max_length=255)
    edition: str | None = Field(default=None, max_length=120)
    language: LanguageCode = "en"
    license_type: str = Field(min_length=1, max_length=64)
    license_details: str = Field(min_length=1)
    source_url: str | None = None


class AdminVerseReviewItem(BaseModel):
    id: UUID
    chapter_number: int
    verse_number: int
    reference: str
    sanskrit_text: str
    text_status: str
    translations_count: int
    commentaries_count: int


class UpdateVerseVerificationRequest(BaseModel):
    status: Literal["verified", "rejected", "needs_review"]
    notes: str | None = Field(default=None, max_length=500)


class RebuildEmbeddingsRequest(BaseModel):
    languages: list[LanguageCode] = Field(default_factory=lambda: ["en", "hi", "hinglish"])
    limit: int | None = Field(default=None, ge=1, le=5000)


class RebuildEmbeddingsResponse(BaseModel):
    provider: str
    model: str
    dimensions: int
    embeddings_upserted: int
