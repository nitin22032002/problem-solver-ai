from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.core.dependencies import get_current_user, get_optional_current_user
from app.modules.auth.models import User
from app.modules.lessons.schemas import (
    BookmarkItem,
    CreateBookmarkRequest,
    DailyLessonItem,
    LanguageCode,
    LessonCompletionResponse,
    PaginatedLessons,
    UserLessonProgressSummary,
)
from app.modules.lessons.service import (
    delete_bookmark,
    get_lesson_detail,
    get_today_lesson,
    get_user_lesson_progress,
    list_bookmarks,
    list_published_lessons,
    mark_lesson_complete,
    upsert_bookmark,
)
from app.modules.users.models import UserPreferences

router = APIRouter(tags=["Lessons & Bookmarks"])


@router.get("/lessons/today", response_model=DailyLessonItem)
async def get_lessons_today(
    db: Annotated[AsyncSession, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
    current_user: Annotated[User | None, Depends(get_optional_current_user)],
    timezone: Annotated[str | None, Query(max_length=64)] = None,
    language: Annotated[LanguageCode | None, Query()] = None,
) -> DailyLessonItem:
    return await get_today_lesson(
        db,
        user=current_user,
        settings=settings,
        timezone_override=timezone,
        language_override=language,
    )


@router.get("/lessons", response_model=PaginatedLessons)
async def browse_lessons(
    db: Annotated[AsyncSession, Depends(get_db)],
    current_user: Annotated[User | None, Depends(get_optional_current_user)],
    language: Annotated[LanguageCode | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> PaginatedLessons:
    return await list_published_lessons(
        db, user=current_user, language=language, limit=limit, offset=offset
    )


@router.get("/lessons/{lesson_id}", response_model=DailyLessonItem)
async def read_lesson_detail(
    lesson_id: UUID,
    db: Annotated[AsyncSession, Depends(get_db)],
    current_user: Annotated[User | None, Depends(get_optional_current_user)],
) -> DailyLessonItem:
    return await get_lesson_detail(db, lesson_id=lesson_id, user=current_user)


@router.post("/lessons/{lesson_id}/complete", response_model=LessonCompletionResponse)
async def complete_lesson(
    lesson_id: UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> LessonCompletionResponse:
    return await mark_lesson_complete(db, user=current_user, lesson_id=lesson_id)


@router.get("/users/me/lesson-progress", response_model=UserLessonProgressSummary)
async def read_my_lesson_progress(
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> UserLessonProgressSummary:
    return await get_user_lesson_progress(db, user=current_user, settings=settings)


@router.get("/users/me/bookmarks", response_model=list[BookmarkItem])
async def read_my_bookmarks(
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> list[BookmarkItem]:
    prefs = (
        await db.execute(select(UserPreferences).where(UserPreferences.user_id == current_user.id))
    ).scalar_one_or_none()
    lang = prefs.preferred_language if prefs else settings.default_language
    return await list_bookmarks(
        db, user=current_user, settings=settings, preferred_language=lang
    )


@router.post(
    "/users/me/bookmarks",
    response_model=BookmarkItem,
    status_code=status.HTTP_201_CREATED,
)
async def create_my_bookmark(
    payload: CreateBookmarkRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> BookmarkItem:
    prefs = (
        await db.execute(select(UserPreferences).where(UserPreferences.user_id == current_user.id))
    ).scalar_one_or_none()
    lang = prefs.preferred_language if prefs else settings.default_language
    return await upsert_bookmark(
        db,
        user=current_user,
        payload=payload,
        settings=settings,
        preferred_language=lang,
    )


@router.delete("/users/me/bookmarks/{verse_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_my_bookmark(
    verse_id: UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> Response:
    await delete_bookmark(db, user=current_user, verse_id=verse_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
