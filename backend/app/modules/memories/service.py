from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from fastapi import status
from sqlalchemy import delete, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.crypto import decrypt_user_text, encrypt_user_text
from app.core.errors import AppError
from app.modules.audit.service import record_audit_event
from app.modules.auth.models import User
from app.modules.conversations.models import Conversation, ConversationSummary
from app.modules.memories.models import UserMemory
from app.modules.memories.schemas import (
    CreateMemoryRequest,
    MemorySettingsResponse,
    UpdateMemoryRequest,
    UserMemoryItem,
)
from app.modules.users.models import UserPreferences
from app.modules.users.service import get_or_create_preferences


def _memory_cache_key(user_id: UUID) -> str:
    return f"memory_ctx:{user_id}"


async def _clear_memory_cache(redis_client: Any | None, user_id: UUID) -> bool:
    if redis_client is None or not hasattr(redis_client, "delete"):
        return False
    try:
        await redis_client.delete(_memory_cache_key(user_id))
        return True
    except Exception:
        return False


async def _get_owned_memory(
    db: AsyncSession, *, user_id: UUID, memory_id: UUID
) -> UserMemory:
    mem = (
        await db.execute(
            select(UserMemory).where(UserMemory.id == memory_id, UserMemory.user_id == user_id)
        )
    ).scalar_one_or_none()
    if mem is None:
        raise AppError(
            code="memory_not_found",
            message="Memory not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )
    return mem


def _to_memory_item(row: UserMemory, *, settings: Settings) -> UserMemoryItem:
    plain_content = decrypt_user_text(
        row.content,
        settings=settings,
        user_id=row.user_id,
        purpose="user_memory",
    )
    return UserMemoryItem(
        id=row.id,
        memory_type=row.memory_type,  # type: ignore[arg-type]
        content=plain_content,
        source_conversation_id=row.source_conversation_id,
        user_approved=row.user_approved,
        expires_at=row.expires_at,
        created_at=row.created_at,
        updated_at=row.updated_at,
    )


async def list_memories(
    db: AsyncSession, *, user: User, settings: Settings
) -> list[UserMemoryItem]:
    rows = (
        await db.execute(
            select(UserMemory)
            .where(UserMemory.user_id == user.id)
            .order_by(UserMemory.updated_at.desc(), UserMemory.created_at.desc())
        )
    ).scalars().all()
    return [_to_memory_item(row, settings=settings) for row in rows]


async def create_memory(
    db: AsyncSession,
    *,
    user: User,
    payload: CreateMemoryRequest,
    settings: Settings,
    redis_client: Any | None = None,
) -> UserMemoryItem:
    if payload.source_conversation_id is not None:
        conv = (
            await db.execute(
                select(Conversation.id).where(
                    Conversation.id == payload.source_conversation_id,
                    Conversation.user_id == user.id,
                )
            )
        ).scalar_one_or_none()
        if conv is None:
            raise AppError(
                code="conversation_not_found",
                message="Referenced conversation not found.",
                status_code=status.HTTP_404_NOT_FOUND,
            )

    approved = (
        payload.user_approved
        if payload.user_approved is not None
        else (not settings.memory_require_user_approval or payload.source_conversation_id is None)
    )
    stored_content = (
        payload.content
        if payload.content.startswith("e2ee:v1:")
        else encrypt_user_text(
            payload.content,
            settings=settings,
            user_id=user.id,
            purpose="user_memory",
        )
    )
    mem = UserMemory(
        user_id=user.id,
        memory_type=payload.memory_type,
        content=stored_content,
        source_conversation_id=payload.source_conversation_id,
        user_approved=approved,
        expires_at=payload.expires_at,
    )
    db.add(mem)
    await db.flush()
    await record_audit_event(
        db,
        actor_user_id=user.id,
        action="memories.created",
        target_type="user_memory",
        target_id=str(mem.id),
        metadata={"memory_type": mem.memory_type, "user_approved": mem.user_approved},
        settings=settings,
    )
    await db.commit()
    await db.refresh(mem)
    await _clear_memory_cache(redis_client, user.id)
    return _to_memory_item(mem, settings=settings)


async def update_memory(
    db: AsyncSession,
    *,
    user: User,
    memory_id: UUID,
    payload: UpdateMemoryRequest,
    settings: Settings,
    redis_client: Any | None = None,
) -> UserMemoryItem:
    mem = await _get_owned_memory(db, user_id=user.id, memory_id=memory_id)
    if payload.memory_type is not None:
        mem.memory_type = payload.memory_type
    if payload.content is not None:
        mem.content = (
            payload.content
            if payload.content.startswith("e2ee:v1:")
            else encrypt_user_text(
                payload.content,
                settings=settings,
                user_id=user.id,
                purpose="user_memory",
            )
        )
    if payload.user_approved is not None:
        mem.user_approved = payload.user_approved
    if payload.expires_at is not None:
        mem.expires_at = payload.expires_at

    await record_audit_event(
        db,
        actor_user_id=user.id,
        action="memories.updated",
        target_type="user_memory",
        target_id=str(mem.id),
        metadata={"user_approved": mem.user_approved},
        settings=settings,
    )
    await db.commit()
    await db.refresh(mem)
    await _clear_memory_cache(redis_client, user.id)
    return _to_memory_item(mem, settings=settings)


async def delete_memory(
    db: AsyncSession,
    *,
    user: User,
    memory_id: UUID,
    redis_client: Any | None = None,
) -> None:
    mem = await _get_owned_memory(db, user_id=user.id, memory_id=memory_id)
    await db.delete(mem)

    # Purge any derived conversation summaries so deleted personal context does not linger
    user_conv_ids = select(Conversation.id).where(Conversation.user_id == user.id)
    summary_del = await db.execute(
        delete(ConversationSummary).where(
            ConversationSummary.conversation_id.in_(user_conv_ids)
        )
    )
    purged_summaries = int(getattr(summary_del, "rowcount", 0) or 0)
    cache_cleared = await _clear_memory_cache(redis_client, user.id)

    await record_audit_event(
        db,
        actor_user_id=user.id,
        action="memories.deleted",
        target_type="user_memory",
        target_id=str(memory_id),
        metadata={
            "purged_summaries": purged_summaries,
            "cache_cleared": cache_cleared,
        },
    )
    await db.commit()


async def update_memory_settings(
    db: AsyncSession,
    *,
    user: User,
    memory_enabled: bool,
    settings: Settings,
    redis_client: Any | None = None,
) -> MemorySettingsResponse:
    prefs = await get_or_create_preferences(db, user=user, settings=settings)
    prefs.memory_enabled = memory_enabled
    cache_cleared = await _clear_memory_cache(redis_client, user.id)
    await record_audit_event(
        db,
        actor_user_id=user.id,
        action="memories.settings_updated",
        target_type="user_preferences",
        target_id=str(user.id),
        metadata={"memory_enabled": memory_enabled, "cache_cleared": cache_cleared},
    )
    await db.commit()
    return MemorySettingsResponse(memory_enabled=prefs.memory_enabled)


async def get_approved_prompt_memories(
    db: AsyncSession,
    *,
    user_id: UUID,
    settings: Settings,
) -> list[str]:
    """Return formatted approved memories ONLY when memory_enabled is True."""
    prefs = (
        await db.execute(select(UserPreferences).where(UserPreferences.user_id == user_id))
    ).scalar_one_or_none()
    if prefs is not None and not prefs.memory_enabled:
        return []

    now = datetime.now(UTC)
    rows = (
        await db.execute(
            select(UserMemory)
            .where(
                UserMemory.user_id == user_id,
                UserMemory.user_approved.is_(True),
                or_(UserMemory.expires_at.is_(None), UserMemory.expires_at > now),
            )
            .order_by(UserMemory.updated_at.desc())
            .limit(settings.memory_prompt_limit)
        )
    ).scalars().all()
    result: list[str] = []
    for m in rows:
        plain = decrypt_user_text(
            m.content,
            settings=settings,
            user_id=user_id,
            purpose="user_memory",
        )
        # Client-sealed e2ee memories stay strictly unreadable by server/LLM
        if plain.startswith("e2ee:v1:"):
            continue
        result.append(f"[{m.memory_type}] {plain}")
    return result
