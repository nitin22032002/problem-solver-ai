from datetime import UTC, datetime
from typing import Any
from uuid import UUID, uuid4

from pgvector.sqlalchemy import Vector
from sqlalchemy import (
    JSON,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    Uuid,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base

JSONVariant = JSONB().with_variant(JSON(), "sqlite")
VectorVariant = Vector(768).with_variant(JSON(), "sqlite")


class Scripture(Base):
    __tablename__ = "scriptures"

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    canonical_identifier: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    primary_language: Mapped[str] = mapped_column(String(16), nullable=False, default="sa")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(UTC)
    )


class SourceDocument(Base):
    __tablename__ = "source_documents"
    __table_args__ = (
        UniqueConstraint(
            "scripture_id",
            "checksum",
            "author_or_translator",
            "language",
            name="uq_source_documents_checksum_author",
        ),
    )

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    scripture_id: Mapped[UUID] = mapped_column(
        Uuid, ForeignKey("scriptures.id", ondelete="CASCADE"), nullable=False
    )
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    author_or_translator: Mapped[str] = mapped_column(String(255), nullable=False)
    publisher: Mapped[str | None] = mapped_column(String(255), nullable=True)
    edition: Mapped[str | None] = mapped_column(String(120), nullable=True)
    language: Mapped[str] = mapped_column(String(16), nullable=False)
    license_type: Mapped[str] = mapped_column(String(64), nullable=False)
    license_details: Mapped[str] = mapped_column(Text, nullable=False)
    source_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    file_object_key: Mapped[str | None] = mapped_column(Text, nullable=True)
    checksum: Mapped[str] = mapped_column(String(128), nullable=False)
    ingestion_status: Mapped[str] = mapped_column(String(32), nullable=False, default="pending")
    verification_status: Mapped[str] = mapped_column(
        String(32), nullable=False, default="needs_review"
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(UTC)
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(UTC),
        onupdate=lambda: datetime.now(UTC),
    )


class Chapter(Base):
    __tablename__ = "chapters"
    __table_args__ = (
        UniqueConstraint("scripture_id", "chapter_number", name="uq_chapters_scripture_number"),
    )

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    scripture_id: Mapped[UUID] = mapped_column(
        Uuid, ForeignKey("scriptures.id", ondelete="CASCADE"), nullable=False
    )
    chapter_number: Mapped[int] = mapped_column(Integer, nullable=False)
    title_sanskrit: Mapped[str | None] = mapped_column(Text, nullable=True)
    title_iast: Mapped[str | None] = mapped_column(Text, nullable=True)
    localized_titles: Mapped[dict[str, Any]] = mapped_column(
        JSONVariant, nullable=False, default=dict
    )
    localized_summaries: Mapped[dict[str, Any]] = mapped_column(
        JSONVariant, nullable=False, default=dict
    )
    colophon: Mapped[dict[str, Any] | None] = mapped_column(JSONVariant, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(UTC)
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(UTC),
        onupdate=lambda: datetime.now(UTC),
    )


class Verse(Base):
    __tablename__ = "verses"
    __table_args__ = (
        UniqueConstraint("chapter_id", "verse_number", name="uq_verses_chapter_number"),
        Index("ix_verses_status", "text_status"),
    )

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    chapter_id: Mapped[UUID] = mapped_column(
        Uuid, ForeignKey("chapters.id", ondelete="CASCADE"), nullable=False
    )
    verse_number: Mapped[int] = mapped_column(Integer, nullable=False)
    global_verse_number: Mapped[int | None] = mapped_column(Integer, nullable=True)
    speaker: Mapped[str | None] = mapped_column(String(120), nullable=True)
    sanskrit_text: Mapped[str] = mapped_column(Text, nullable=False)
    transliteration: Mapped[str | None] = mapped_column(Text, nullable=True)
    text_status: Mapped[str] = mapped_column(String(32), nullable=False, default="needs_review")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(UTC)
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(UTC),
        onupdate=lambda: datetime.now(UTC),
    )

    chapter: Mapped[Chapter] = relationship()
    translations: Mapped[list["Translation"]] = relationship(back_populates="verse")
    commentaries: Mapped[list["Commentary"]] = relationship(back_populates="verse")


class Translation(Base):
    __tablename__ = "translations"
    __table_args__ = (
        UniqueConstraint(
            "verse_id",
            "source_document_id",
            "language",
            name="uq_translations_verse_source_lang",
        ),
        Index("ix_translations_status_lang", "verification_status", "language"),
    )

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    verse_id: Mapped[UUID] = mapped_column(
        Uuid, ForeignKey("verses.id", ondelete="CASCADE"), nullable=False
    )
    source_document_id: Mapped[UUID] = mapped_column(
        Uuid, ForeignKey("source_documents.id", ondelete="CASCADE"), nullable=False
    )
    language: Mapped[str] = mapped_column(String(16), nullable=False)
    translation_text: Mapped[str] = mapped_column(Text, nullable=False)
    verification_status: Mapped[str] = mapped_column(
        String(32), nullable=False, default="needs_review"
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(UTC)
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(UTC),
        onupdate=lambda: datetime.now(UTC),
    )

    verse: Mapped[Verse] = relationship(back_populates="translations")
    source_document: Mapped[SourceDocument] = relationship()


class Commentary(Base):
    __tablename__ = "commentaries"

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    verse_id: Mapped[UUID | None] = mapped_column(
        Uuid, ForeignKey("verses.id", ondelete="CASCADE"), nullable=True
    )
    source_document_id: Mapped[UUID] = mapped_column(
        Uuid, ForeignKey("source_documents.id", ondelete="CASCADE"), nullable=False
    )
    language: Mapped[str] = mapped_column(String(16), nullable=False)
    commentary_text: Mapped[str] = mapped_column(Text, nullable=False)
    verification_status: Mapped[str] = mapped_column(
        String(32), nullable=False, default="needs_review"
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(UTC)
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(UTC),
        onupdate=lambda: datetime.now(UTC),
    )

    verse: Mapped[Verse | None] = relationship(back_populates="commentaries")
    source_document: Mapped[SourceDocument] = relationship()


class Concept(Base):
    __tablename__ = "concepts"

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    canonical_name: Mapped[str] = mapped_column(String(120), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False, default="")
    language_neutral_key: Mapped[str] = mapped_column(String(80), nullable=False, unique=True)


class VerseConcept(Base):
    __tablename__ = "verse_concepts"

    verse_id: Mapped[UUID] = mapped_column(
        Uuid, ForeignKey("verses.id", ondelete="CASCADE"), primary_key=True
    )
    concept_id: Mapped[UUID] = mapped_column(
        Uuid, ForeignKey("concepts.id", ondelete="CASCADE"), primary_key=True
    )
    relationship_type: Mapped[str] = mapped_column(String(48), nullable=False, default="teaches")
    review_status: Mapped[str] = mapped_column(String(32), nullable=False, default="needs_review")


class VerseEmbedding(Base):
    __tablename__ = "verse_embeddings"
    __table_args__ = (
        UniqueConstraint(
            "verse_id",
            "source_text_type",
            "language",
            "embedding_model",
            "embedding_version",
            name="uq_verse_embeddings_key",
        ),
    )

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    verse_id: Mapped[UUID] = mapped_column(
        Uuid, ForeignKey("verses.id", ondelete="CASCADE"), nullable=False
    )
    source_text_type: Mapped[str] = mapped_column(String(32), nullable=False)
    language: Mapped[str] = mapped_column(String(16), nullable=False)
    embedding: Mapped[list[float]] = mapped_column(VectorVariant, nullable=False)
    embedding_model: Mapped[str] = mapped_column(String(120), nullable=False)
    embedding_version: Mapped[str] = mapped_column(String(64), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(UTC)
    )
