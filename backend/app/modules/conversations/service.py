import asyncio
import json
import logging
from collections.abc import AsyncIterator
from datetime import UTC, datetime
from uuid import UUID

from fastapi import status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.ai.pipeline import (
    ChatTurnContext,
    GroundedAssistantResult,
    run_grounded_chat_pipeline,
)
from app.core.config import Settings
from app.core.errors import AppError
from app.core.logging import request_id_ctx
from app.modules.audit.service import record_audit_event
from app.modules.auth.models import User
from app.modules.conversations.models import (
    Conversation,
    ConversationSummary,
    Message,
    MessageSource,
)
from app.modules.conversations.schemas import (
    ConversationItem,
    CreateConversationRequest,
    CreateMessageRequest,
    MessageItem,
    PaginatedConversations,
    PaginatedMessages,
    ScriptureReferenceCard,
    UpdateConversationRequest,
)
from app.modules.scriptures.models import Translation, Verse
from app.modules.scriptures.service import _pick_translation

logger = logging.getLogger(__name__)
DEFAULT_CONVERSATION_TITLE = "New Reflection"


def _derive_title(first_message: str) -> str:
    cleaned = " ".join(first_message.strip().split())
    if len(cleaned) <= 72:
        return cleaned
    return f"{cleaned[:69].rstrip()}..."


async def _get_owned_conversation(
    db: AsyncSession,
    *,
    conversation_id: UUID,
    user_id: UUID,
) -> Conversation:
    conv = (
        await db.execute(
            select(Conversation).where(
                Conversation.id == conversation_id,
                Conversation.user_id == user_id,
            )
        )
    ).scalar_one_or_none()
    if conv is None:
        raise AppError(
            code="conversation_not_found",
            message="Conversation not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )
    return conv


async def _hydrate_message_items(
    db: AsyncSession,
    *,
    messages: list[Message],
    fallback_language: str,
) -> list[MessageItem]:
    all_verse_ids = list(
        {
            src.verse_id
            for msg in messages
            for src in msg.sources
        }
    )
    verse_map: dict[UUID, Verse] = {}
    if all_verse_ids:
        verses = (
            await db.execute(
                select(Verse)
                .where(Verse.id.in_(all_verse_ids), Verse.text_status == "verified")
                .options(
                    selectinload(Verse.chapter),
                    selectinload(Verse.translations).selectinload(Translation.source_document),
                )
            )
        ).scalars().all()
        verse_map = {v.id: v for v in verses}

    items: list[MessageItem] = []
    for msg in messages:
        refs: list[ScriptureReferenceCard] = []
        for src in msg.sources:
            v = verse_map.get(src.verse_id)
            if v is None:
                continue
            chosen = _pick_translation(v.translations, msg.language or fallback_language)
            refs.append(
                ScriptureReferenceCard(
                    verse_id=v.id,
                    reference=f"{v.chapter.chapter_number}.{v.verse_number}",
                    speaker=v.speaker,
                    sanskrit_text=v.sanskrit_text,
                    transliteration=v.transliteration,
                    translation=chosen.translation_text if chosen else None,
                    translation_source=(
                        f"{chosen.source_document.author_or_translator} "
                        f"({chosen.source_document.license_type})"
                        if chosen and chosen.source_document
                        else None
                    ),
                    relevance_explanation=src.relevance_explanation,
                )
            )

        items.append(
            MessageItem(
                id=msg.id,
                conversation_id=msg.conversation_id,
                role=msg.role,  # type: ignore[arg-type]
                content=msg.content,
                structured_payload=msg.structured_payload,
                scripture_references=refs,
                language=msg.language,
                status=msg.status,  # type: ignore[arg-type]
                model_version=msg.model_version,
                prompt_version=msg.prompt_version,
                created_at=msg.created_at,
            )
        )
    return items


async def create_conversation(
    db: AsyncSession,
    *,
    user: User,
    payload: CreateConversationRequest,
) -> ConversationItem:
    title = (
        payload.title.strip()
        if payload.title and payload.title.strip()
        else DEFAULT_CONVERSATION_TITLE
    )
    conv = Conversation(
        user_id=user.id,
        title=title,
        language=payload.language,
        status="active",
    )
    db.add(conv)
    await db.commit()
    await db.refresh(conv)
    return ConversationItem.model_validate(conv)


async def list_conversations(
    db: AsyncSession,
    *,
    user: User,
    limit: int = 30,
    offset: int = 0,
) -> PaginatedConversations:
    total = int(
        (
            await db.execute(
                select(func.count(Conversation.id)).where(Conversation.user_id == user.id)
            )
        ).scalar_one()
    )
    rows = (
        await db.execute(
            select(Conversation)
            .where(Conversation.user_id == user.id)
            .order_by(
                func.coalesce(Conversation.last_message_at, Conversation.created_at).desc()
            )
            .offset(offset)
            .limit(limit)
        )
    ).scalars().all()
    return PaginatedConversations(
        items=[ConversationItem.model_validate(r) for r in rows],
        total=total,
        limit=limit,
        offset=offset,
    )


async def get_conversation(
    db: AsyncSession,
    *,
    user: User,
    conversation_id: UUID,
) -> ConversationItem:
    conv = await _get_owned_conversation(db, conversation_id=conversation_id, user_id=user.id)
    return ConversationItem.model_validate(conv)


async def update_conversation(
    db: AsyncSession,
    *,
    user: User,
    conversation_id: UUID,
    payload: UpdateConversationRequest,
) -> ConversationItem:
    conv = await _get_owned_conversation(db, conversation_id=conversation_id, user_id=user.id)
    if payload.title is not None:
        conv.title = payload.title
    if payload.status is not None:
        conv.status = payload.status
    await db.commit()
    await db.refresh(conv)
    return ConversationItem.model_validate(conv)


async def delete_conversation(
    db: AsyncSession,
    *,
    user: User,
    conversation_id: UUID,
) -> None:
    conv = await _get_owned_conversation(db, conversation_id=conversation_id, user_id=user.id)
    await record_audit_event(
        db,
        actor_user_id=user.id,
        action="conversations.deleted",
        target_type="conversation",
        target_id=str(conv.id),
    )
    await db.delete(conv)
    await db.commit()


async def list_messages(
    db: AsyncSession,
    *,
    user: User,
    conversation_id: UUID,
    limit: int = 50,
    offset: int = 0,
) -> PaginatedMessages:
    conv = await _get_owned_conversation(db, conversation_id=conversation_id, user_id=user.id)
    total = int(
        (
            await db.execute(
                select(func.count(Message.id)).where(Message.conversation_id == conv.id)
            )
        ).scalar_one()
    )
    rows = (
        await db.execute(
            select(Message)
            .where(Message.conversation_id == conv.id)
            .options(selectinload(Message.sources))
            .order_by(Message.created_at.asc())
            .offset(offset)
            .limit(limit)
        )
    ).scalars().all()
    items = await _hydrate_message_items(db, messages=list(rows), fallback_language=conv.language)
    return PaginatedMessages(items=items, total=total, limit=limit, offset=offset)


async def _prepare_turn(
    db: AsyncSession,
    *,
    user: User,
    conversation_id: UUID,
    payload: CreateMessageRequest,
    settings: Settings,
) -> tuple[
    Conversation,
    Message,
    Message,
    list[ChatTurnContext],
    str | None,
    str,
]:
    conv = await _get_owned_conversation(db, conversation_id=conversation_id, user_id=user.id)
    effective_lang = payload.language or conv.language

    # Fetch bounded recent completed history + existing derived summary
    recent_rows = (
        await db.execute(
            select(Message)
            .where(Message.conversation_id == conv.id, Message.status == "completed")
            .order_by(Message.created_at.desc())
            .limit(settings.conversation_context_window)
        )
    ).scalars().all()
    recent_context = [
        ChatTurnContext(role=m.role, content=m.content) for m in reversed(recent_rows)
    ]

    summary_row = (
        await db.execute(
            select(ConversationSummary).where(ConversationSummary.conversation_id == conv.id)
        )
    ).scalar_one_or_none()
    summary_text = summary_row.summary if summary_row else None

    if conv.title == DEFAULT_CONVERSATION_TITLE:
        conv.title = _derive_title(payload.content)

    now = datetime.now(UTC)
    user_msg = Message(
        conversation_id=conv.id,
        role="user",
        content=payload.content,
        language=effective_lang,
        status="completed",
        created_at=now,
    )
    assistant_msg = Message(
        conversation_id=conv.id,
        role="assistant",
        content="",
        language=effective_lang,
        status="pending",
    )
    conv.last_message_at = now
    db.add(user_msg)
    db.add(assistant_msg)
    await db.commit()
    await db.refresh(user_msg)
    await db.refresh(assistant_msg)

    return conv, user_msg, assistant_msg, recent_context, summary_text, effective_lang


async def _finalize_assistant_success(
    db: AsyncSession,
    *,
    conv: Conversation,
    assistant_msg: Message,
    result: GroundedAssistantResult,
    settings: Settings,
) -> MessageItem:
    assistant_msg.content = result.to_display_markdown()
    assistant_msg.structured_payload = result.model_dump(mode="json")
    assistant_msg.status = "completed"
    assistant_msg.model_version = result.model_version
    assistant_msg.prompt_version = result.prompt_version

    for idx, cite in enumerate(result.scripture_references):
        db.add(
            MessageSource(
                message_id=assistant_msg.id,
                verse_id=cite.verse_id,
                source_document_id=cite.source_document_id,
                relevance_score=cite.relevance_score,
                relevance_explanation=cite.relevance_explanation,
                display_order=idx,
            )
        )

    conv.last_message_at = datetime.now(UTC)

    # Refresh derived bounded summary when conversation grows beyond context window
    completed_msgs = (
        await db.execute(
            select(Message)
            .where(Message.conversation_id == conv.id, Message.status == "completed")
            .order_by(Message.created_at.asc())
        )
    ).scalars().all()
    if len(completed_msgs) > settings.conversation_context_window:
        older = completed_msgs[: -settings.conversation_context_window]
        summary_lines = [
            f"{m.role}: {' '.join(m.content.split())[:140]}" for m in older[-6:]
        ]
        summary_text = " | ".join(summary_lines)
        existing_sum = (
            await db.execute(
                select(ConversationSummary).where(
                    ConversationSummary.conversation_id == conv.id
                )
            )
        ).scalar_one_or_none()
        if existing_sum is None:
            db.add(
                ConversationSummary(
                    conversation_id=conv.id,
                    summary=summary_text,
                    through_message_id=older[-1].id,
                )
            )
        else:
            existing_sum.summary = summary_text
            existing_sum.through_message_id = older[-1].id

    await db.commit()
    loaded = (
        await db.execute(
            select(Message)
            .where(Message.id == assistant_msg.id)
            .options(selectinload(Message.sources))
        )
    ).scalar_one()
    return (await _hydrate_message_items(db, messages=[loaded], fallback_language=conv.language))[0]


async def _mark_assistant_failed(db: AsyncSession, *, assistant_msg: Message, reason: str) -> None:
    assistant_msg.status = "failed"
    assistant_msg.content = ""
    assistant_msg.structured_payload = {"error": reason}
    await db.commit()


async def send_message_sync(
    db: AsyncSession,
    *,
    user: User,
    conversation_id: UUID,
    payload: CreateMessageRequest,
    settings: Settings,
) -> MessageItem:
    conv, _user_msg, assistant_msg, recent_ctx, summary_text, lang = await _prepare_turn(
        db,
        user=user,
        conversation_id=conversation_id,
        payload=payload,
        settings=settings,
    )
    try:
        from app.modules.memories.service import get_approved_prompt_memories

        personal_memories = await get_approved_prompt_memories(
            db, user_id=user.id, settings=settings
        )
        result, _ = await run_grounded_chat_pipeline(
            db,
            settings=settings,
            user_message=payload.content,
            language=lang,
            recent_messages=recent_ctx,
            conversation_summary=summary_text,
            personal_memories=personal_memories,
        )
    except Exception as exc:
        await _mark_assistant_failed(db, assistant_msg=assistant_msg, reason=str(exc))
        if isinstance(exc, AppError):
            raise
        raise AppError(
            code="ai_generation_failed",
            message="Failed to generate response.",
            status_code=status.HTTP_502_BAD_GATEWAY,
        ) from exc

    return await _finalize_assistant_success(
        db,
        conv=conv,
        assistant_msg=assistant_msg,
        result=result,
        settings=settings,
    )


def _sse_event(event_name: str, data: dict[str, object]) -> str:
    return f"event: {event_name}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


async def stream_message_sse(
    db: AsyncSession,
    *,
    user: User,
    conversation_id: UUID,
    payload: CreateMessageRequest,
    settings: Settings,
) -> AsyncIterator[str]:
    conv, user_msg, assistant_msg, recent_ctx, summary_text, lang = await _prepare_turn(
        db,
        user=user,
        conversation_id=conversation_id,
        payload=payload,
        settings=settings,
    )

    yield _sse_event(
        "meta",
        {
            "user_message_id": str(user_msg.id),
            "assistant_message_id": str(assistant_msg.id),
            "conversation_title": conv.title,
            "request_id": request_id_ctx.get(),
        },
    )

    try:
        from app.modules.memories.service import get_approved_prompt_memories

        personal_memories = await get_approved_prompt_memories(
            db, user_id=user.id, settings=settings
        )
        result, _ = await run_grounded_chat_pipeline(
            db,
            settings=settings,
            user_message=payload.content,
            language=lang,
            recent_messages=recent_ctx,
            conversation_summary=summary_text,
            personal_memories=personal_memories,
        )

        # Stream structured sections incrementally to UI
        for section, text_val in [
            ("acknowledgement", result.acknowledgement),
            ("teaching", result.teaching),
        ]:
            if text_val:
                words = text_val.split(" ")
                chunk_size = 12
                for i in range(0, len(words), chunk_size):
                    piece = " ".join(words[i : i + chunk_size])
                    if i + chunk_size < len(words):
                        piece += " "
                    yield _sse_event("delta", {"section": section, "text": piece})
                    await asyncio.sleep(0)

        if result.safety.requires_real_world_support:
            yield _sse_event("safety", result.safety.model_dump(mode="json"))

        persisted_item = await _finalize_assistant_success(
            db,
            conv=conv,
            assistant_msg=assistant_msg,
            result=result,
            settings=settings,
        )

        yield _sse_event(
            "citations",
            {
                "scripture_references": [
                    ref.model_dump(mode="json") for ref in persisted_item.scripture_references
                ]
            },
        )
        yield _sse_event("done", {"message": persisted_item.model_dump(mode="json")})

    except asyncio.CancelledError:
        await _mark_assistant_failed(db, assistant_msg=assistant_msg, reason="client_disconnected")
        raise
    except AppError as exc:
        await _mark_assistant_failed(db, assistant_msg=assistant_msg, reason=exc.message)
        yield _sse_event("error", {"code": exc.code, "message": exc.message, "retryable": True})
    except Exception as exc:
        logger.exception("Unexpected error during SSE chat stream: %s", exc)
        await _mark_assistant_failed(db, assistant_msg=assistant_msg, reason="internal_error")
        yield _sse_event(
            "error",
            {
                "code": "ai_generation_failed",
                "message": "Unable to complete the response. Please retry.",
                "retryable": True,
            },
        )
