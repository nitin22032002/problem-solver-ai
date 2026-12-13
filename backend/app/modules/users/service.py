from fastapi import status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.errors import AppError
from app.modules.audit.service import record_audit_event
from app.modules.auth.models import User
from app.modules.users.models import UserPreferences
from app.modules.users.schemas import (
    UpdateUserPreferencesRequest,
    UpdateUserProfileRequest,
    UserPreferencesSchema,
    UserProfile,
)


async def update_user_profile(
    db: AsyncSession,
    *,
    user: User,
    payload: UpdateUserProfileRequest,
) -> UserProfile:
    changed_fields: list[str] = []

    if payload.display_name is not None and payload.display_name != user.display_name:
        user.display_name = payload.display_name
        changed_fields.append("display_name")

    if "email" in payload.model_fields_set:
        normalized_email = str(payload.email).strip().lower() if payload.email else None
        if normalized_email != user.email:
            if normalized_email is not None:
                existing = await db.execute(
                    select(User.id).where(
                        func.lower(User.email) == normalized_email,
                        User.id != user.id,
                    )
                )
                if existing.scalar_one_or_none() is not None:
                    raise AppError(
                        code="email_taken",
                        message="That email address is already in use.",
                        status_code=status.HTTP_409_CONFLICT,
                    )
            user.email = normalized_email
            changed_fields.append("email")

    if changed_fields:
        await record_audit_event(
            db,
            actor_user_id=user.id,
            action="users.profile_updated",
            target_type="user",
            target_id=str(user.id),
            metadata={"fields": changed_fields},
        )
        try:
            await db.commit()
        except IntegrityError as exc:
            await db.rollback()
            raise AppError(
                code="email_taken",
                message="That email address is already in use.",
                status_code=status.HTTP_409_CONFLICT,
            ) from exc
        await db.refresh(user)

    return UserProfile.model_validate(user)


async def get_or_create_preferences(
    db: AsyncSession,
    *,
    user: User,
    settings: Settings,
) -> UserPreferences:
    result = await db.execute(select(UserPreferences).where(UserPreferences.user_id == user.id))
    prefs = result.scalar_one_or_none()
    if prefs is None:
        prefs = UserPreferences(
            user_id=user.id,
            preferred_language=settings.default_language,
            timezone=settings.default_timezone,
        )
        db.add(prefs)
        await db.commit()
        await db.refresh(prefs)
    return prefs


async def update_user_preferences(
    db: AsyncSession,
    *,
    user: User,
    payload: UpdateUserPreferencesRequest,
    settings: Settings,
) -> UserPreferencesSchema:
    prefs = await get_or_create_preferences(db, user=user, settings=settings)
    changed_fields: list[str] = []

    updates = payload.model_dump(exclude_unset=True, exclude_none=True)
    for field, value in updates.items():
        if getattr(prefs, field) != value:
            setattr(prefs, field, value)
            changed_fields.append(field)

    if changed_fields:
        await record_audit_event(
            db,
            actor_user_id=user.id,
            action="users.preferences_updated",
            target_type="user_preferences",
            target_id=str(user.id),
            metadata={"fields": changed_fields},
        )
        await db.commit()
        await db.refresh(prefs)

    return UserPreferencesSchema.model_validate(prefs)
