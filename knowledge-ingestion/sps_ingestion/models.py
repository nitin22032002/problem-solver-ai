from typing import Literal

from pydantic import BaseModel, Field

LanguageCode = Literal["en", "hi", "hinglish", "sa"]


class SourceSpec(BaseModel):
    key: str
    title: str
    author_or_translator: str
    publisher: str | None = None
    edition: str | None = None
    language: LanguageCode
    license_type: str
    license_details: str
    source_url: str | None = None


class ParsedChapter(BaseModel):
    chapter_number: int
    title_sanskrit: str | None = None
    title_iast: str | None = None
    localized_titles: dict[str, str] = Field(default_factory=dict)
    localized_summaries: dict[str, str] = Field(default_factory=dict)
    colophon: dict[str, str] | None = None


class ParsedVerse(BaseModel):
    chapter_number: int
    verse_number: int
    global_verse_number: int | None = None
    speaker: str | None = None
    sanskrit_text: str
    transliteration: str | None = None


class ParsedTranslation(BaseModel):
    chapter_number: int
    verse_number: int
    source_key: str
    language: LanguageCode
    translation_text: str


class ParsedCommentary(BaseModel):
    chapter_number: int
    verse_number: int
    source_key: str
    language: LanguageCode
    commentary_text: str


class IngestionWarning(BaseModel):
    code: str
    reference: str | None = None
    message: str


class IngestionBundle(BaseModel):
    sources: dict[str, SourceSpec] = Field(default_factory=dict)
    chapters: list[ParsedChapter] = Field(default_factory=list)
    verses: list[ParsedVerse] = Field(default_factory=list)
    translations: list[ParsedTranslation] = Field(default_factory=list)
    commentaries: list[ParsedCommentary] = Field(default_factory=list)
    warnings: list[IngestionWarning] = Field(default_factory=list)
    excluded_authors: list[str] = Field(default_factory=list)
