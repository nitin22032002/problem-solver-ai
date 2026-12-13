import json
from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Body, Depends, File, Form, Query, UploadFile, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.evaluation.runner import EvaluationSummary, run_evaluation_suite
from app.ai.intent import IntentClassifier
from app.ai.rag import RetrievalBundle, ScriptureRetriever
from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.core.dependencies import require_admin
from app.core.errors import AppError
from app.modules.auth.models import User
from app.modules.feedback.schemas import (
    AdminUpdateFeedbackRequest,
    FeedbackItem,
    FeedbackStatus,
)
from app.modules.feedback.service import admin_list_feedback, admin_update_feedback
from app.modules.lessons.schemas import (
    AdminCreateLessonRequest,
    AdminPublishLessonRequest,
    AdminUpdateLessonRequest,
    DailyLessonItem,
    PaginatedLessons,
)
from app.modules.lessons.service import (
    admin_create_lesson,
    admin_list_lessons,
    admin_set_lesson_status,
    admin_update_lesson,
)
from app.modules.scriptures.schemas import (
    AdminVerseReviewItem,
    CreateSourceDocumentRequest,
    LanguageCode,
    RebuildEmbeddingsRequest,
    RebuildEmbeddingsResponse,
    SourceDocumentItem,
    UpdateVerseVerificationRequest,
)
from app.modules.scriptures.service import (
    create_source_document,
    ingest_structured_chapter_json,
    list_source_documents,
    list_verses_for_review,
    rebuild_verse_embeddings,
    update_verse_verification,
)

router = APIRouter(prefix="/admin", tags=["Admin"])
MAX_SOURCE_UPLOAD_BYTES = 15 * 1024 * 1024  # 15 MB


@router.get("/source-documents", response_model=list[SourceDocumentItem])
async def admin_list_source_documents(
    _admin: Annotated[User, Depends(require_admin)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> list[SourceDocumentItem]:
    return await list_source_documents(db)


@router.post(
    "/source-documents",
    response_model=SourceDocumentItem,
    status_code=status.HTTP_201_CREATED,
)
async def admin_create_source_document(
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[AsyncSession, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
    title: Annotated[str, Form()],
    author_or_translator: Annotated[str, Form()],
    license_type: Annotated[str, Form()],
    license_details: Annotated[str, Form()],
    language: Annotated[LanguageCode, Form()] = "en",
    scripture_identifier: Annotated[str, Form()] = "bhagavad_gita",
    publisher: Annotated[str | None, Form()] = None,
    edition: Annotated[str | None, Form()] = None,
    source_url: Annotated[str | None, Form()] = None,
    file: Annotated[UploadFile | None, File()] = None,
) -> SourceDocumentItem:
    file_bytes: bytes | None = None
    filename: str | None = None
    content_type: str | None = None
    if file is not None:
        raw = await file.read(MAX_SOURCE_UPLOAD_BYTES + 1)
        if len(raw) > MAX_SOURCE_UPLOAD_BYTES:
            raise AppError(
                code="file_too_large",
                message="Uploaded source document exceeds 15 MB limit.",
                status_code=status.HTTP_413_CONTENT_TOO_LARGE,
            )
        file_bytes = raw
        filename = file.filename
        content_type = file.content_type

    payload = CreateSourceDocumentRequest(
        scripture_identifier=scripture_identifier,
        title=title,
        author_or_translator=author_or_translator,
        publisher=publisher,
        edition=edition,
        language=language,
        license_type=license_type,
        license_details=license_details,
        source_url=source_url,
    )
    return await create_source_document(
        db,
        settings=settings,
        payload=payload,
        file_bytes=file_bytes,
        filename=filename,
        content_type=content_type,
        admin_user=admin,
    )


@router.post("/source-documents/{source_id}/ingest", status_code=status.HTTP_202_ACCEPTED)
async def admin_ingest_source_document(
    source_id: UUID,
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[AsyncSession, Depends(get_db)],
    payload: Annotated[dict[str, Any], Body()],
) -> dict[str, Any]:
    if "chapter_number" not in payload or not isinstance(payload.get("verses"), list):
        raise AppError(
            code="invalid_ingestion_payload",
            message="Payload must include integer 'chapter_number' and list 'verses'.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        )
    try:
        json.dumps(payload)
    except TypeError as exc:
        raise AppError(
            code="invalid_ingestion_payload",
            message="Payload must be valid JSON.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        ) from exc
    return await ingest_structured_chapter_json(
        db,
        source_id=source_id,
        raw_json=payload,
        admin_user=admin,
    )


@router.get("/verses/review", response_model=list[AdminVerseReviewItem])
async def admin_list_verses_review(
    _admin: Annotated[User, Depends(require_admin)],
    db: Annotated[AsyncSession, Depends(get_db)],
    status_filter: str = Query(
        default="needs_review",
        alias="status",
        pattern="^(draft|needs_review|verified|rejected)$",
    ),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
) -> list[AdminVerseReviewItem]:
    return await list_verses_for_review(
        db,
        status_filter=status_filter,
        limit=limit,
        offset=offset,
    )


@router.patch("/verses/{verse_id}/verification", response_model=AdminVerseReviewItem)
async def admin_update_verse_verification(
    verse_id: UUID,
    payload: UpdateVerseVerificationRequest,
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> AdminVerseReviewItem:
    return await update_verse_verification(
        db,
        verse_id=verse_id,
        new_status=payload.status,
        notes=payload.notes,
        admin_user=admin,
    )


@router.post(
    "/embeddings/rebuild",
    response_model=RebuildEmbeddingsResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
async def admin_rebuild_embeddings(
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[AsyncSession, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
    payload: Annotated[RebuildEmbeddingsRequest | None, Body()] = None,
) -> RebuildEmbeddingsResponse:
    req = payload or RebuildEmbeddingsRequest()
    return await rebuild_verse_embeddings(
        db,
        settings=settings,
        languages=list(req.languages),
        limit=req.limit,
        admin_user=admin,
    )


@router.get("/ai/retrieval-debug", response_model=RetrievalBundle)
async def admin_retrieval_debug(
    _admin: Annotated[User, Depends(require_admin)],
    db: Annotated[AsyncSession, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
    q: Annotated[str, Query(min_length=1, max_length=500)],
    language: Annotated[LanguageCode, Query()] = "en",
) -> RetrievalBundle:
    intent = IntentClassifier().classify(q)
    bundle, _ = await ScriptureRetriever().retrieve(
        db,
        settings=settings,
        question=q,
        language=language,
        intent=intent,
    )
    return bundle


@router.get("/ai/evaluations", response_model=EvaluationSummary)
async def admin_ai_evaluations(
    _admin: Annotated[User, Depends(require_admin)],
    db: Annotated[AsyncSession, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
    limit: int | None = Query(default=50, ge=1, le=500),
) -> EvaluationSummary:
    return await run_evaluation_suite(db, settings=settings, limit=limit)


@router.get("/lessons", response_model=PaginatedLessons)
async def admin_get_lessons(
    _admin: Annotated[User, Depends(require_admin)],
    db: Annotated[AsyncSession, Depends(get_db)],
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> PaginatedLessons:
    return await admin_list_lessons(db, limit=limit, offset=offset)


@router.post(
    "/lessons",
    response_model=DailyLessonItem,
    status_code=status.HTTP_201_CREATED,
)
async def admin_post_lesson(
    payload: AdminCreateLessonRequest,
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> DailyLessonItem:
    return await admin_create_lesson(db, payload=payload, admin_user=admin)


@router.patch("/lessons/{lesson_id}", response_model=DailyLessonItem)
async def admin_patch_lesson(
    lesson_id: UUID,
    payload: AdminUpdateLessonRequest,
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> DailyLessonItem:
    return await admin_update_lesson(db, lesson_id=lesson_id, payload=payload, admin_user=admin)


@router.post("/lessons/{lesson_id}/publish", response_model=DailyLessonItem)
async def admin_publish_lesson(
    lesson_id: UUID,
    payload: AdminPublishLessonRequest,
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> DailyLessonItem:
    return await admin_set_lesson_status(
        db, lesson_id=lesson_id, new_status=payload.status, admin_user=admin
    )


@router.get("/feedback", response_model=list[FeedbackItem])
async def admin_get_feedback(
    _admin: Annotated[User, Depends(require_admin)],
    db: Annotated[AsyncSession, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
    status_filter: Annotated[FeedbackStatus | None, Query(alias="status")] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> list[FeedbackItem]:
    return await admin_list_feedback(
        db,
        settings=settings,
        status_filter=status_filter,
        limit=limit,
        offset=offset,
    )


@router.patch("/feedback/{feedback_id}", response_model=FeedbackItem)
async def admin_patch_feedback(
    feedback_id: UUID,
    payload: AdminUpdateFeedbackRequest,
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[AsyncSession, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> FeedbackItem:
    return await admin_update_feedback(
        db,
        feedback_id=feedback_id,
        payload=payload,
        admin_user=admin,
        settings=settings,
    )
