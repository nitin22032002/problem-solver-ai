from uuid import UUID

from fastapi import status
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.crypto import (
    _SYSTEM_NAMESPACE_UUID,
    decrypt_user_text,
    encrypt_user_text,
)
from app.core.errors import AppError
from app.modules.audit.service import record_audit_event
from app.modules.auth.models import User
from app.modules.feedback.models import UserFeedback
from app.modules.feedback.schemas import (
    AdminUpdateFeedbackRequest,
    CreateFeedbackRequest,
    FeedbackCategory,
    FeedbackItem,
    FeedbackStatus,
    PublicFeedbackListResponse,
)

_PURPOSE_FEEDBACK_MSG = "feedback_message"
_PURPOSE_FEEDBACK_TITLE = "feedback_title"


def _encryption_owner(user_id: UUID | None) -> UUID:
    return user_id or _SYSTEM_NAMESPACE_UUID


def _to_feedback_item(
    row: UserFeedback,
    *,
    settings: Settings,
    viewer: User | None,
) -> FeedbackItem:
    owner_uuid = _encryption_owner(row.user_id)
    decrypted_msg = decrypt_user_text(
        row.message,
        settings=settings,
        user_id=owner_uuid,
        purpose=_PURPOSE_FEEDBACK_MSG,
    )
    decrypted_title = (
        decrypt_user_text(
            row.title,
            settings=settings,
            user_id=owner_uuid,
            purpose=_PURPOSE_FEEDBACK_TITLE,
        )
        if row.title is not None
        else None
    )
    is_owner = bool(viewer is not None and row.user_id == viewer.id)
    return FeedbackItem(
        id=row.id,
        author_name=row.author_name,
        rating=row.rating,
        category=row.category,  # type: ignore[arg-type]
        title=decrypted_title,
        message=decrypted_msg,
        page_context=row.page_context,
        is_public=row.is_public,
        status=row.status,  # type: ignore[arg-type]
        admin_note=row.admin_note,
        is_owner=is_owner,
        created_at=row.created_at,
        updated_at=row.updated_at,
    )


async def list_public_feedback(
    db: AsyncSession,
    *,
    settings: Settings,
    viewer: User | None = None,
    category: FeedbackCategory | None = None,
    limit: int = 30,
    offset: int = 0,
) -> PublicFeedbackListResponse:
    base_stmt = select(UserFeedback).where(
        UserFeedback.is_public.is_(True),
        UserFeedback.status != "hidden",
    )
    all_rows = (
        await db.execute(base_stmt.order_by(desc(UserFeedback.created_at)))
    ).scalars().all()

    rating_counts = {"5": 0, "4": 0, "3": 0, "2": 0, "1": 0}
    total_score = 0
    for row in all_rows:
        key = str(row.rating)
        if key in rating_counts:
            rating_counts[key] += 1
        total_score += row.rating

    total_reviews = len(all_rows)
    average_rating = round(total_score / total_reviews, 2) if total_reviews else 0.0

    filtered = (
        [r for r in all_rows if r.category == category]
        if category is not None
        else list(all_rows)
    )
    sliced = filtered[offset : offset + limit]
    return PublicFeedbackListResponse(
        average_rating=average_rating,
        total_reviews=total_reviews,
        rating_counts=rating_counts,
        items=[_to_feedback_item(r, settings=settings, viewer=viewer) for r in sliced],
    )


async def create_feedback(
    db: AsyncSession,
    *,
    payload: CreateFeedbackRequest,
    settings: Settings,
    current_user: User | None = None,
) -> FeedbackItem:
    cleaned_message = payload.message.strip()
    if not payload.is_public and len(cleaned_message) < 3:
        raise AppError(
            code="feedback_message_required",
            message="Please enter a short note describing your private feedback or bug report.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        )
    cleaned_title = payload.title.strip() if payload.title and payload.title.strip() else None
    cleaned_author = (
        payload.author_name.strip()
        if payload.author_name and payload.author_name.strip()
        else (current_user.display_name if current_user else "Anonymous Seeker")
    )

    owner_uuid = _encryption_owner(current_user.id if current_user else None)
    # Private feedback (e.g. bug reports, private suggestions) is encrypted at rest.
    stored_message = (
        cleaned_message
        if payload.is_public
        else encrypt_user_text(
            cleaned_message,
            settings=settings,
            user_id=owner_uuid,
            purpose=_PURPOSE_FEEDBACK_MSG,
        )
    )
    stored_title = (
        cleaned_title
        if payload.is_public or cleaned_title is None
        else encrypt_user_text(
            cleaned_title,
            settings=settings,
            user_id=owner_uuid,
            purpose=_PURPOSE_FEEDBACK_TITLE,
        )
    )

    row = UserFeedback(
        user_id=current_user.id if current_user else None,
        author_name=cleaned_author[:80],
        rating=payload.rating,
        category=payload.category,
        title=stored_title[:140] if payload.is_public and stored_title else stored_title,
        message=stored_message,
        page_context=payload.page_context.strip()[:64] if payload.page_context else None,
        is_public=payload.is_public,
        status="published",
    )
    db.add(row)
    await db.flush()

    await record_audit_event(
        db,
        actor_user_id=current_user.id if current_user else None,
        action="feedback_submitted",
        target_type="user_feedback",
        target_id=str(row.id),
        metadata={"category": payload.category, "is_public": payload.is_public},
        settings=settings,
    )
    await db.commit()
    await db.refresh(row)
    return _to_feedback_item(row, settings=settings, viewer=current_user)


async def list_my_feedback(
    db: AsyncSession,
    *,
    current_user: User,
    settings: Settings,
) -> list[FeedbackItem]:
    rows = (
        await db.execute(
            select(UserFeedback)
            .where(UserFeedback.user_id == current_user.id)
            .order_by(desc(UserFeedback.created_at))
        )
    ).scalars().all()
    return [_to_feedback_item(r, settings=settings, viewer=current_user) for r in rows]


async def delete_feedback(
    db: AsyncSession,
    *,
    feedback_id: UUID,
    current_user: User,
    settings: Settings,
) -> None:
    row = (
        await db.execute(select(UserFeedback).where(UserFeedback.id == feedback_id))
    ).scalar_one_or_none()
    if row is None:
        raise AppError(
            code="feedback_not_found",
            message="Feedback item not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )
    if current_user.role != "admin" and row.user_id != current_user.id:
        raise AppError(
            code="forbidden",
            message="You can only delete your own review or feedback.",
            status_code=status.HTTP_403_FORBIDDEN,
        )
    await record_audit_event(
        db,
        actor_user_id=current_user.id,
        action="feedback_deleted",
        target_type="user_feedback",
        target_id=str(row.id),
        settings=settings,
    )
    await db.delete(row)
    await db.commit()


async def admin_list_feedback(
    db: AsyncSession,
    *,
    settings: Settings,
    status_filter: FeedbackStatus | None = None,
    limit: int = 50,
    offset: int = 0,
) -> list[FeedbackItem]:
    stmt = select(UserFeedback).order_by(desc(UserFeedback.created_at))
    if status_filter is not None:
        stmt = stmt.where(UserFeedback.status == status_filter)
    rows = (await db.execute(stmt.offset(offset).limit(limit))).scalars().all()
    return [_to_feedback_item(r, settings=settings, viewer=None) for r in rows]


async def admin_update_feedback(
    db: AsyncSession,
    *,
    feedback_id: UUID,
    payload: AdminUpdateFeedbackRequest,
    admin_user: User,
    settings: Settings,
) -> FeedbackItem:
    row = (
        await db.execute(select(UserFeedback).where(UserFeedback.id == feedback_id))
    ).scalar_one_or_none()
    if row is None:
        raise AppError(
            code="feedback_not_found",
            message="Feedback item not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )
    if payload.status is not None:
        row.status = payload.status
    if payload.admin_note is not None:
        cleaned_note = payload.admin_note.strip()
        row.admin_note = cleaned_note if cleaned_note else None
    await record_audit_event(
        db,
        actor_user_id=admin_user.id,
        action="admin_feedback_updated",
        target_type="user_feedback",
        target_id=str(row.id),
        metadata={"status": row.status},
        settings=settings,
    )
    await db.commit()
    await db.refresh(row)
    return _to_feedback_item(row, settings=settings, viewer=None)
