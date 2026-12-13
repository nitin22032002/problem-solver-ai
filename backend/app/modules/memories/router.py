from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Request, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.core.dependencies import get_current_user, get_redis_from_request
from app.modules.auth.models import User
from app.modules.memories.schemas import (
    CreateMemoryRequest,
    MemorySettingsRequest,
    MemorySettingsResponse,
    UpdateMemoryRequest,
    UserMemoryItem,
)
from app.modules.memories.service import (
    create_memory,
    delete_memory,
    list_memories,
    update_memory,
    update_memory_settings,
)

router = APIRouter(prefix="/users/me", tags=["Memories"])


@router.get("/memories", response_model=list[UserMemoryItem])
async def get_my_memories(
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> list[UserMemoryItem]:
    return await list_memories(db, user=current_user, settings=settings)


@router.post("/memories", response_model=UserMemoryItem, status_code=status.HTTP_201_CREATED)
async def post_my_memory(
    payload: CreateMemoryRequest,
    request: Request,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> UserMemoryItem:
    return await create_memory(
        db,
        user=current_user,
        payload=payload,
        settings=settings,
        redis_client=get_redis_from_request(request),
    )


@router.patch("/memories/{memory_id}", response_model=UserMemoryItem)
async def patch_my_memory(
    memory_id: UUID,
    payload: UpdateMemoryRequest,
    request: Request,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> UserMemoryItem:
    return await update_memory(
        db,
        user=current_user,
        memory_id=memory_id,
        payload=payload,
        settings=settings,
        redis_client=get_redis_from_request(request),
    )


@router.delete("/memories/{memory_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_my_memory(
    memory_id: UUID,
    request: Request,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> Response:
    await delete_memory(
        db,
        user=current_user,
        memory_id=memory_id,
        redis_client=get_redis_from_request(request),
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.patch("/memory-settings", response_model=MemorySettingsResponse)
async def patch_my_memory_settings(
    payload: MemorySettingsRequest,
    request: Request,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> MemorySettingsResponse:
    return await update_memory_settings(
        db,
        user=current_user,
        memory_enabled=payload.memory_enabled,
        settings=settings,
        redis_client=get_redis_from_request(request),
    )
