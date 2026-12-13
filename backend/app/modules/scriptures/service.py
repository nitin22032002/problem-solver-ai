import hashlib
import re
import unicodedata
from collections import defaultdict
from typing import Any
from uuid import UUID

from fastapi import status
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import Settings
from app.core.errors import AppError
from app.core.storage import ObjectStorageClient
from app.modules.audit.service import record_audit_event
from app.modules.auth.models import User
from app.modules.scriptures.embeddings import get_embedding_provider
from app.modules.scriptures.models import (
    Chapter,
    Commentary,
    Scripture,
    SourceDocument,
    Translation,
    Verse,
    VerseEmbedding,
)
from app.modules.scriptures.schemas import (
    AdminVerseReviewItem,
    ChapterItem,
    CommentaryItem,
    CreateSourceDocumentRequest,
    RebuildEmbeddingsResponse,
    ScriptureItem,
    SearchResponse,
    SearchResultItem,
    SourceAttribution,
    SourceDocumentItem,
    TranslationItem,
    VerseDetailResponse,
    VerseSummaryItem,
)

_REF_RE = re.compile(
    r"^\s*(?:bg|bhagavad\s*gita|gita)?\s*(\d{1,2})\s*[.:/\-]\s*(\d{1,3})\s*$",
    re.IGNORECASE,
)


def _pick_translation(
    translations: list[Translation],
    preferred_language: str,
) -> Translation | None:
    verified = [t for t in translations if t.verification_status == "verified"]
    if not verified:
        return None
    for t in verified:
        if t.language == preferred_language:
            return t
    for fallback in ("en", "hi", "hinglish", "sa"):
        for t in verified:
            if t.language == fallback:
                return t
    return verified[0]


async def list_scriptures(db: AsyncSession) -> list[ScriptureItem]:
    rows = (await db.execute(select(Scripture).order_by(Scripture.name))).scalars().all()
    return [ScriptureItem.model_validate(r) for r in rows]


async def list_chapters(db: AsyncSession, *, scripture_id: UUID) -> list[ChapterItem]:
    scripture = (
        await db.execute(select(Scripture).where(Scripture.id == scripture_id))
    ).scalar_one_or_none()
    if scripture is None:
        raise AppError(
            code="scripture_not_found",
            message="Scripture not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )

    chapters = (
        await db.execute(
            select(Chapter)
            .where(Chapter.scripture_id == scripture_id)
            .order_by(Chapter.chapter_number)
        )
    ).scalars().all()

    counts_rows = (
        await db.execute(
            select(Verse.chapter_id, func.count(Verse.id))
            .where(Verse.text_status == "verified")
            .group_by(Verse.chapter_id)
        )
    ).all()
    counts = {cid: int(cnt) for cid, cnt in counts_rows}

    result: list[ChapterItem] = []
    for ch in chapters:
        item = ChapterItem.model_validate(ch)
        item.verse_count = counts.get(ch.id, 0)
        result.append(item)
    return result


async def list_chapter_verses(
    db: AsyncSession,
    *,
    chapter_id: UUID,
    language: str = "en",
) -> list[VerseSummaryItem]:
    chapter = (
        await db.execute(select(Chapter).where(Chapter.id == chapter_id))
    ).scalar_one_or_none()
    if chapter is None:
        raise AppError(
            code="chapter_not_found",
            message="Chapter not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )

    verses = (
        await db.execute(
            select(Verse)
            .where(Verse.chapter_id == chapter_id, Verse.text_status == "verified")
            .options(selectinload(Verse.translations).selectinload(Translation.source_document))
            .order_by(Verse.verse_number)
        )
    ).scalars().all()

    items: list[VerseSummaryItem] = []
    for v in verses:
        chosen = _pick_translation(v.translations, language)
        items.append(
            VerseSummaryItem(
                id=v.id,
                chapter_id=v.chapter_id,
                chapter_number=chapter.chapter_number,
                verse_number=v.verse_number,
                global_verse_number=v.global_verse_number,
                reference=f"{chapter.chapter_number}.{v.verse_number}",
                speaker=v.speaker,
                sanskrit_text=v.sanskrit_text,
                transliteration=v.transliteration,
                primary_translation=chosen.translation_text if chosen else None,
                primary_translation_source=(
                    f"{chosen.source_document.author_or_translator} "
                    f"({chosen.source_document.license_type})"
                    if chosen and chosen.source_document
                    else None
                ),
            )
        )
    return items


async def get_verse_detail(db: AsyncSession, *, verse_id: UUID) -> VerseDetailResponse:
    verse = (
        await db.execute(
            select(Verse)
            .where(Verse.id == verse_id, Verse.text_status == "verified")
            .options(
                selectinload(Verse.chapter),
                selectinload(Verse.translations).selectinload(Translation.source_document),
                selectinload(Verse.commentaries).selectinload(Commentary.source_document),
            )
        )
    ).scalar_one_or_none()

    if verse is None:
        raise AppError(
            code="verse_not_found",
            message="Verified verse not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )

    verified_translations = [
        TranslationItem(
            id=tr.id,
            language=tr.language,
            translation_text=tr.translation_text,
            verification_status=tr.verification_status,
            source=SourceAttribution.model_validate(tr.source_document),
        )
        for tr in sorted(verse.translations, key=lambda x: (x.language, x.id))
        if tr.verification_status == "verified"
    ]

    verified_commentaries = [
        CommentaryItem(
            id=cm.id,
            language=cm.language,
            commentary_text=cm.commentary_text,
            verification_status=cm.verification_status,
            source=SourceAttribution.model_validate(cm.source_document),
        )
        for cm in sorted(verse.commentaries, key=lambda x: (x.language, x.id))
        if cm.verification_status == "verified"
    ]

    return VerseDetailResponse(
        id=verse.id,
        chapter_id=verse.chapter_id,
        chapter_number=verse.chapter.chapter_number,
        verse_number=verse.verse_number,
        global_verse_number=verse.global_verse_number,
        reference=f"{verse.chapter.chapter_number}.{verse.verse_number}",
        speaker=verse.speaker,
        sanskrit_text=verse.sanskrit_text,
        transliteration=verse.transliteration,
        text_status=verse.text_status,
        translations=verified_translations,
        commentaries=verified_commentaries,
    )


async def search_verses(
    db: AsyncSession,
    *,
    settings: Settings,
    query: str,
    language: str = "en",
    limit: int = 10,
) -> SearchResponse:
    cleaned = query.strip()
    if not cleaned:
        return SearchResponse(query=query, language=language, total=0, results=[])

    # 1. Direct chapter.verse reference lookup (e.g. "2.47", "BG 18:66")
    ref_match = _REF_RE.match(cleaned)
    if ref_match:
        ch_num, v_num = int(ref_match.group(1)), int(ref_match.group(2))
        verse = (
            await db.execute(
                select(Verse)
                .join(Chapter, Verse.chapter_id == Chapter.id)
                .where(
                    Chapter.chapter_number == ch_num,
                    Verse.verse_number == v_num,
                    Verse.text_status == "verified",
                )
                .options(
                    selectinload(Verse.chapter),
                    selectinload(Verse.translations).selectinload(Translation.source_document),
                )
            )
        ).scalar_one_or_none()
        if verse is not None:
            chosen = _pick_translation(verse.translations, language)
            return SearchResponse(
                query=query,
                language=language,
                total=1,
                results=[
                    SearchResultItem(
                        verse_id=verse.id,
                        chapter_number=ch_num,
                        verse_number=v_num,
                        reference=f"{ch_num}.{v_num}",
                        speaker=verse.speaker,
                        sanskrit_text=verse.sanskrit_text,
                        transliteration=verse.transliteration,
                        matched_translation=chosen.translation_text if chosen else None,
                        translation_source=(
                            chosen.source_document.author_or_translator
                            if chosen and chosen.source_document
                            else None
                        ),
                        match_type="reference",
                        score=1.0,
                    )
                ],
            )

    # 2. Keyword search across verified verses & verified translations
    tokens = [tok for tok in re.split(r"\s+", cleaned) if len(tok) >= 2][:6] or [cleaned]
    kw_scores: dict[UUID, float] = defaultdict(float)

    phrase_pattern = f"%{cleaned}%"
    phrase_hits = (
        await db.execute(
            select(Verse.id)
            .outerjoin(
                Translation,
                (Translation.verse_id == Verse.id)
                & (Translation.verification_status == "verified"),
            )
            .where(
                Verse.text_status == "verified",
                (
                    Verse.sanskrit_text.ilike(phrase_pattern)
                    | Verse.transliteration.ilike(phrase_pattern)
                    | Translation.translation_text.ilike(phrase_pattern)
                ),
            )
            .limit(30)
        )
    ).scalars().all()
    for rank, vid in enumerate(dict.fromkeys(phrase_hits), start=1):
        kw_scores[vid] += 2.0 / (20 + rank)

    for tok in tokens:
        pat = f"%{tok}%"
        tok_hits = (
            await db.execute(
                select(Verse.id)
                .outerjoin(
                    Translation,
                    (Translation.verse_id == Verse.id)
                    & (Translation.verification_status == "verified"),
                )
                .where(
                    Verse.text_status == "verified",
                    (
                        Verse.sanskrit_text.ilike(pat)
                        | Verse.transliteration.ilike(pat)
                        | Translation.translation_text.ilike(pat)
                    ),
                )
                .limit(25)
            )
        ).scalars().all()
        for rank, vid in enumerate(dict.fromkeys(tok_hits), start=1):
            kw_scores[vid] += 1.0 / (60 + rank)

    # 3. Optional pgvector semantic similarity (PostgreSQL + embeddings present + provider ready)
    vector_used = False
    dialect_name = db.bind.dialect.name if db.bind is not None else "sqlite"
    if dialect_name == "postgresql":
        has_embeddings = (
            await db.execute(select(VerseEmbedding.id).limit(1))
        ).scalar_one_or_none()
        if has_embeddings is not None:
            try:
                provider = get_embedding_provider(settings)
                query_vec = (await provider.embed_texts([cleaned]))[0]
                dist_expr = VerseEmbedding.embedding.cosine_distance(query_vec)
                vec_rows = (
                    await db.execute(
                        select(VerseEmbedding.verse_id, dist_expr.label("dist"))
                        .join(Verse, Verse.id == VerseEmbedding.verse_id)
                        .where(
                            Verse.text_status == "verified",
                            VerseEmbedding.language == language,
                        )
                        .order_by(dist_expr)
                        .limit(limit * 2)
                    )
                ).all()
                if vec_rows:
                    vector_used = True
                    for rank, (vid, dist) in enumerate(vec_rows, start=1):
                        sim = max(0.0, 1.0 - float(dist))
                        kw_scores[vid] += (1.0 / (60 + rank)) + (0.25 * sim)
            except AppError:
                # Embedding provider unconfigured (e.g. missing key): degrade gracefully to keyword
                pass

    if not kw_scores:
        return SearchResponse(query=query, language=language, total=0, results=[])

    ranked_ids = [
        vid for vid, _ in sorted(kw_scores.items(), key=lambda kv: kv[1], reverse=True)[:limit]
    ]
    verses = (
        await db.execute(
            select(Verse)
            .where(Verse.id.in_(ranked_ids), Verse.text_status == "verified")
            .options(
                selectinload(Verse.chapter),
                selectinload(Verse.translations).selectinload(Translation.source_document),
            )
        )
    ).scalars().all()
    verse_map = {v.id: v for v in verses}

    results: list[SearchResultItem] = []
    for vid in ranked_ids:
        v = verse_map.get(vid)
        if v is None:
            continue
        chosen = _pick_translation(v.translations, language)
        results.append(
            SearchResultItem(
                verse_id=v.id,
                chapter_number=v.chapter.chapter_number,
                verse_number=v.verse_number,
                reference=f"{v.chapter.chapter_number}.{v.verse_number}",
                speaker=v.speaker,
                sanskrit_text=v.sanskrit_text,
                transliteration=v.transliteration,
                matched_translation=chosen.translation_text if chosen else None,
                translation_source=(
                    chosen.source_document.author_or_translator
                    if chosen and chosen.source_document
                    else None
                ),
                match_type="hybrid" if vector_used else "keyword",
                score=round(kw_scores[vid], 4),
            )
        )

    return SearchResponse(query=query, language=language, total=len(results), results=results)


# ============================================================================
# Admin Services
# ============================================================================


async def list_source_documents(db: AsyncSession) -> list[SourceDocumentItem]:
    rows = (
        await db.execute(select(SourceDocument).order_by(SourceDocument.created_at.desc()))
    ).scalars().all()
    return [SourceDocumentItem.model_validate(r) for r in rows]


async def create_source_document(
    db: AsyncSession,
    *,
    settings: Settings,
    payload: CreateSourceDocumentRequest,
    file_bytes: bytes | None,
    filename: str | None,
    content_type: str | None,
    admin_user: User,
) -> SourceDocumentItem:
    scripture = (
        await db.execute(
            select(Scripture).where(Scripture.canonical_identifier == payload.scripture_identifier)
        )
    ).scalar_one_or_none()
    if scripture is None:
        scripture = Scripture(
            name="Śrīmad Bhagavad Gītā",
            canonical_identifier=payload.scripture_identifier,
            primary_language="sa",
        )
        db.add(scripture)
        await db.flush()

    if file_bytes is not None:
        checksum = hashlib.sha256(file_bytes).hexdigest()
        safe_name = filename or "source.json"
        object_key = f"sources/{payload.scripture_identifier}/{checksum[:12]}-{safe_name}"
        try:
            storage = ObjectStorageClient(settings)
            await storage.put_bytes(
                key=object_key,
                data=file_bytes,
                content_type=content_type or "application/json",
            )
        except Exception as exc:
            raise AppError(
                code="object_storage_error",
                message=f"Failed to upload source file to object storage: {exc}",
                status_code=status.HTTP_502_BAD_GATEWAY,
            ) from exc
    else:
        checksum = hashlib.sha256(
            f"{payload.title}|{payload.author_or_translator}|{payload.language}".encode()
        ).hexdigest()
        object_key = None

    existing = (
        await db.execute(
            select(SourceDocument).where(
                SourceDocument.scripture_id == scripture.id,
                SourceDocument.checksum == checksum,
                SourceDocument.author_or_translator == payload.author_or_translator,
                SourceDocument.language == payload.language,
            )
        )
    ).scalar_one_or_none()
    if existing is not None:
        return SourceDocumentItem.model_validate(existing)

    doc = SourceDocument(
        scripture_id=scripture.id,
        title=payload.title,
        author_or_translator=payload.author_or_translator,
        publisher=payload.publisher,
        edition=payload.edition,
        language=payload.language,
        license_type=payload.license_type,
        license_details=payload.license_details,
        source_url=payload.source_url,
        file_object_key=object_key,
        checksum=checksum,
        ingestion_status="pending",
        verification_status="needs_review",
    )
    db.add(doc)
    await db.flush()

    await record_audit_event(
        db,
        actor_user_id=admin_user.id,
        action="admin.source_document_created",
        target_type="source_document",
        target_id=str(doc.id),
        metadata={"author": doc.author_or_translator, "license": doc.license_type},
    )
    await db.commit()
    await db.refresh(doc)
    return SourceDocumentItem.model_validate(doc)


async def ingest_structured_chapter_json(
    db: AsyncSession,
    *,
    source_id: UUID,
    raw_json: dict[str, Any],
    admin_user: User,
) -> dict[str, Any]:
    """Idempotently ingest a structured chapter JSON into needs_review records."""
    doc = (
        await db.execute(select(SourceDocument).where(SourceDocument.id == source_id))
    ).scalar_one_or_none()
    if doc is None:
        raise AppError(
            code="source_not_found",
            message="Source document not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )

    ch_num = int(raw_json["chapter_number"])
    chapter = (
        await db.execute(
            select(Chapter).where(
                Chapter.scripture_id == doc.scripture_id,
                Chapter.chapter_number == ch_num,
            )
        )
    ).scalar_one_or_none()
    if chapter is None:
        title_meta = raw_json.get("chapter_title") or {}
        summary_meta = raw_json.get("chapter_summary") or {}
        chapter = Chapter(
            scripture_id=doc.scripture_id,
            chapter_number=ch_num,
            title_sanskrit=title_meta.get("sanskrit"),
            title_iast=title_meta.get("iast"),
            localized_titles=title_meta if isinstance(title_meta, dict) else {},
            localized_summaries=summary_meta if isinstance(summary_meta, dict) else {},
        )
        db.add(chapter)
        await db.flush()

    verses_ingested = 0
    translations_ingested = 0
    for item in raw_json.get("verses", []):
        v_num = int(item["verse_number"])
        sanskrit = unicodedata.normalize("NFC", str(item["sanskrit_text"])).strip()
        translit = item.get("transliteration")
        verse = (
            await db.execute(
                select(Verse).where(Verse.chapter_id == chapter.id, Verse.verse_number == v_num)
            )
        ).scalar_one_or_none()
        if verse is None:
            verse = Verse(
                chapter_id=chapter.id,
                verse_number=v_num,
                speaker=item.get("speaker"),
                sanskrit_text=sanskrit,
                transliteration=translit,
                text_status="needs_review",
            )
            db.add(verse)
            await db.flush()
        verses_ingested += 1

        if item.get("translation_text"):
            existing_tr = (
                await db.execute(
                    select(Translation).where(
                        Translation.verse_id == verse.id,
                        Translation.source_document_id == doc.id,
                        Translation.language == doc.language,
                    )
                )
            ).scalar_one_or_none()
            if existing_tr is None:
                db.add(
                    Translation(
                        verse_id=verse.id,
                        source_document_id=doc.id,
                        language=doc.language,
                        translation_text=unicodedata.normalize(
                            "NFC", str(item["translation_text"])
                        ).strip(),
                        verification_status="needs_review",
                    )
                )
            else:
                existing_tr.translation_text = unicodedata.normalize(
                    "NFC", str(item["translation_text"])
                ).strip()
            translations_ingested += 1

    doc.ingestion_status = "ingested"
    await record_audit_event(
        db,
        actor_user_id=admin_user.id,
        action="admin.source_document_ingested",
        target_type="source_document",
        target_id=str(doc.id),
        metadata={"chapter": ch_num, "verses": verses_ingested},
    )
    await db.commit()
    return {
        "source_document_id": str(doc.id),
        "chapter_number": ch_num,
        "verses_processed": verses_ingested,
        "translations_processed": translations_ingested,
    }


async def list_verses_for_review(
    db: AsyncSession,
    *,
    status_filter: str = "needs_review",
    limit: int = 50,
    offset: int = 0,
) -> list[AdminVerseReviewItem]:
    verses = (
        await db.execute(
            select(Verse)
            .join(Chapter, Verse.chapter_id == Chapter.id)
            .where(Verse.text_status == status_filter)
            .options(
                selectinload(Verse.chapter),
                selectinload(Verse.translations),
                selectinload(Verse.commentaries),
            )
            .order_by(Chapter.chapter_number, Verse.verse_number)
            .offset(offset)
            .limit(limit)
        )
    ).scalars().all()

    return [
        AdminVerseReviewItem(
            id=v.id,
            chapter_number=v.chapter.chapter_number,
            verse_number=v.verse_number,
            reference=f"{v.chapter.chapter_number}.{v.verse_number}",
            sanskrit_text=v.sanskrit_text,
            text_status=v.text_status,
            translations_count=len(v.translations),
            commentaries_count=len(v.commentaries),
        )
        for v in verses
    ]


async def update_verse_verification(
    db: AsyncSession,
    *,
    verse_id: UUID,
    new_status: str,
    notes: str | None,
    admin_user: User,
) -> AdminVerseReviewItem:
    verse = (
        await db.execute(
            select(Verse)
            .where(Verse.id == verse_id)
            .options(
                selectinload(Verse.chapter),
                selectinload(Verse.translations),
                selectinload(Verse.commentaries),
            )
        )
    ).scalar_one_or_none()
    if verse is None:
        raise AppError(
            code="verse_not_found",
            message="Verse not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )

    verse.text_status = new_status
    await db.execute(
        update(Translation)
        .where(Translation.verse_id == verse.id)
        .values(verification_status=new_status)
    )
    await db.execute(
        update(Commentary)
        .where(Commentary.verse_id == verse.id)
        .values(verification_status=new_status)
    )

    await record_audit_event(
        db,
        actor_user_id=admin_user.id,
        action="admin.verse_verification_updated",
        target_type="verse",
        target_id=str(verse.id),
        metadata={
            "reference": f"{verse.chapter.chapter_number}.{verse.verse_number}",
            "status": new_status,
            "notes": notes,
        },
    )
    await db.commit()
    await db.refresh(verse)

    return AdminVerseReviewItem(
        id=verse.id,
        chapter_number=verse.chapter.chapter_number,
        verse_number=verse.verse_number,
        reference=f"{verse.chapter.chapter_number}.{verse.verse_number}",
        sanskrit_text=verse.sanskrit_text,
        text_status=verse.text_status,
        translations_count=len(verse.translations),
        commentaries_count=len(verse.commentaries),
    )


async def rebuild_verse_embeddings(
    db: AsyncSession,
    *,
    settings: Settings,
    languages: list[str],
    limit: int | None,
    admin_user: User,
) -> RebuildEmbeddingsResponse:
    provider = get_embedding_provider(settings)

    stmt = (
        select(Translation, Verse, Chapter)
        .join(Verse, Translation.verse_id == Verse.id)
        .join(Chapter, Verse.chapter_id == Chapter.id)
        .where(
            Verse.text_status == "verified",
            Translation.verification_status == "verified",
            Translation.language.in_(languages),
        )
        .order_by(Chapter.chapter_number, Verse.verse_number, Translation.language)
    )
    if limit is not None:
        stmt = stmt.limit(limit)

    rows = (await db.execute(stmt)).all()
    upserted = 0
    batch_size = 50

    for idx in range(0, len(rows), batch_size):
        chunk = rows[idx : idx + batch_size]
        texts = [
            f"BG {ch.chapter_number}.{v.verse_number}: {tr.translation_text}"
            for tr, v, ch in chunk
        ]
        vectors = await provider.embed_texts(texts)

        for (tr, v, _ch), vec in zip(chunk, vectors, strict=True):
            existing = (
                await db.execute(
                    select(VerseEmbedding).where(
                        VerseEmbedding.verse_id == v.id,
                        VerseEmbedding.source_text_type == "translation",
                        VerseEmbedding.language == tr.language,
                        VerseEmbedding.embedding_model == provider.model_name,
                        VerseEmbedding.embedding_version == "v1",
                    )
                )
            ).scalar_one_or_none()
            if existing is None:
                db.add(
                    VerseEmbedding(
                        verse_id=v.id,
                        source_text_type="translation",
                        language=tr.language,
                        embedding=vec,
                        embedding_model=provider.model_name,
                        embedding_version="v1",
                    )
                )
            else:
                existing.embedding = vec
            upserted += 1

    await record_audit_event(
        db,
        actor_user_id=admin_user.id,
        action="admin.embeddings_rebuilt",
        target_type="verse_embeddings",
        metadata={
            "provider": provider.provider_name,
            "model": provider.model_name,
            "count": upserted,
        },
    )
    await db.commit()

    return RebuildEmbeddingsResponse(
        provider=provider.provider_name,
        model=provider.model_name,
        dimensions=provider.dimensions,
        embeddings_upserted=upserted,
    )
