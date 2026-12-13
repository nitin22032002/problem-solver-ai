from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.core.dependencies import (
    enforce_feedback_rate_limit,
    get_current_user,
    get_optional_current_user,
)
from app.modules.auth.models import User
from app.modules.feedback.schemas import (
    CreateFeedbackRequest,
    FeedbackCategory,
    FeedbackItem,
    PublicFeedbackListResponse,
)
from app.modules.feedback.service import (
    create_feedback,
    delete_feedback,
    list_my_feedback,
    list_public_feedback,
)

router = APIRouter(prefix="/feedback", tags=["feedback"])


@router.get("", response_model=PublicFeedbackListResponse)
async def get_public_feedback(
    db: Annotated[AsyncSession, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
    current_user: Annotated[User | None, Depends(get_optional_current_user)],
    category: FeedbackCategory | None = None,
    limit: int = Query(default=30, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
) -> PublicFeedbackListResponse:
    return await list_public_feedback(
        db,
        settings=settings,
        viewer=current_user,
        category=category,
        limit=limit,
        offset=offset,
    )


@router.post(
    "",
    response_model=FeedbackItem,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(enforce_feedback_rate_limit)],
)
async def post_feedback(
    payload: CreateFeedbackRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
    current_user: Annotated[User | None, Depends(get_optional_current_user)],
) -> FeedbackItem:
    return await create_feedback(
        db,
        payload=payload,
        settings=settings,
        current_user=current_user,
    )


@router.get("/mine", response_model=list[FeedbackItem])
async def get_my_feedback(
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> list[FeedbackItem]:
    return await list_my_feedback(
        db,
        current_user=current_user,
        settings=settings,
    )


@router.delete("/{feedback_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_feedback(
    feedback_id: UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> Response:
    await delete_feedback(
        db,
        feedback_id=feedback_id,
        current_user=current_user,
        settings=settings,
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)
