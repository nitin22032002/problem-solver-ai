from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Response, status
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.core.dependencies import enforce_chat_rate_limit, get_current_user
from app.modules.auth.models import User
from app.modules.conversations.schemas import (
    ConversationItem,
    CreateConversationRequest,
    CreateMessageRequest,
    MessageItem,
    PaginatedConversations,
    PaginatedMessages,
    UpdateConversationRequest,
)
from app.modules.conversations.service import (
    create_conversation,
    delete_conversation,
    get_conversation,
    list_conversations,
    list_messages,
    send_message_sync,
    stream_message_sse,
    update_conversation,
)

router = APIRouter(prefix="/conversations", tags=["Conversations"])


@router.post("", response_model=ConversationItem, status_code=status.HTTP_201_CREATED)
async def create_new_conversation(
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
    payload: CreateConversationRequest | None = None,
) -> ConversationItem:
    return await create_conversation(
        db,
        user=current_user,
        payload=payload or CreateConversationRequest(),
        settings=settings,
    )


@router.get("", response_model=PaginatedConversations)
async def get_my_conversations(
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
    limit: int = Query(default=30, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
) -> PaginatedConversations:
    return await list_conversations(
        db, user=current_user, settings=settings, limit=limit, offset=offset
    )


@router.get("/{conversation_id}", response_model=ConversationItem)
async def get_my_conversation(
    conversation_id: UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> ConversationItem:
    return await get_conversation(
        db, user=current_user, conversation_id=conversation_id, settings=settings
    )


@router.patch("/{conversation_id}", response_model=ConversationItem)
async def patch_my_conversation(
    conversation_id: UUID,
    payload: UpdateConversationRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> ConversationItem:
    return await update_conversation(
        db,
        user=current_user,
        conversation_id=conversation_id,
        payload=payload,
        settings=settings,
    )


@router.delete("/{conversation_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_my_conversation(
    conversation_id: UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> Response:
    await delete_conversation(
        db, user=current_user, conversation_id=conversation_id, settings=settings
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/{conversation_id}/messages", response_model=PaginatedMessages)
async def get_conversation_messages(
    conversation_id: UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
) -> PaginatedMessages:
    return await list_messages(
        db,
        user=current_user,
        conversation_id=conversation_id,
        settings=settings,
        limit=limit,
        offset=offset,
    )


@router.post(
    "/{conversation_id}/messages",
    response_model=MessageItem,
    dependencies=[Depends(enforce_chat_rate_limit)],
)
async def post_conversation_message(
    conversation_id: UUID,
    payload: CreateMessageRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> MessageItem | StreamingResponse:
    if payload.stream:
        return StreamingResponse(
            stream_message_sse(
                db,
                user=current_user,
                conversation_id=conversation_id,
                payload=payload,
                settings=settings,
            ),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )
    return await send_message_sync(
        db,
        user=current_user,
        conversation_id=conversation_id,
        payload=payload,
        settings=settings,
    )
