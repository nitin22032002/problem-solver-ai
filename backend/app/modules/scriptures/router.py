from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.qa import ScriptureAskRequest, ScriptureAskResponse, ask_scripture_question
from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.core.dependencies import enforce_chat_rate_limit
from app.modules.scriptures.schemas import (
    ChapterItem,
    ScriptureItem,
    SearchResponse,
    VerseDetailResponse,
    VerseSummaryItem,
)
from app.modules.scriptures.service import (
    get_verse_detail,
    list_chapter_verses,
    list_chapters,
    list_scriptures,
    search_verses,
)

router = APIRouter(tags=["Scriptures"])


@router.get("/scriptures", response_model=list[ScriptureItem])
async def get_scriptures(
    db: Annotated[AsyncSession, Depends(get_db)],
) -> list[ScriptureItem]:
    return await list_scriptures(db)


@router.get("/scriptures/search", response_model=SearchResponse)
async def search_scriptures(
    db: Annotated[AsyncSession, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
    q: str = Query(min_length=1, max_length=200),
    language: str = Query(default="en", pattern="^(en|hi|hinglish|sa)$"),
    limit: int = Query(default=10, ge=1, le=50),
) -> SearchResponse:
    return await search_verses(
        db,
        settings=settings,
        query=q,
        language=language,
        limit=limit,
    )


@router.get("/scriptures/{scripture_id}/chapters", response_model=list[ChapterItem])
async def get_scripture_chapters(
    scripture_id: UUID,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> list[ChapterItem]:
    return await list_chapters(db, scripture_id=scripture_id)


@router.get("/chapters/{chapter_id}/verses", response_model=list[VerseSummaryItem])
async def get_chapter_verses(
    chapter_id: UUID,
    db: Annotated[AsyncSession, Depends(get_db)],
    language: str = Query(default="en", pattern="^(en|hi|hinglish|sa)$"),
) -> list[VerseSummaryItem]:
    return await list_chapter_verses(db, chapter_id=chapter_id, language=language)


@router.get("/verses/{verse_id}", response_model=VerseDetailResponse)
async def get_verse(
    verse_id: UUID,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> VerseDetailResponse:
    return await get_verse_detail(db, verse_id=verse_id)


@router.post(
    "/scriptures/ask",
    response_model=ScriptureAskResponse,
    dependencies=[Depends(enforce_chat_rate_limit)],
)
async def ask_about_scripture(
    payload: ScriptureAskRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> ScriptureAskResponse:
    return await ask_scripture_question(db, settings=settings, req=payload)
