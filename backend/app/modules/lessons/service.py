import hashlib
from datetime import UTC, date, datetime, timedelta
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import Settings
from app.core.crypto import decrypt_user_text, encrypt_user_text
from app.core.errors import AppError
from app.modules.audit.service import record_audit_event
from app.modules.auth.models import User
from app.modules.lessons.models import Bookmark, DailyLesson, LessonProgress
from app.modules.lessons.schemas import (
    AdminCreateLessonRequest,
    AdminUpdateLessonRequest,
    BookmarkItem,
    CreateBookmarkRequest,
    DailyLessonItem,
    LessonCompletionResponse,
    LessonProgressEntry,
    LessonVersePayload,
    PaginatedLessons,
    UserLessonProgressSummary,
)
from app.modules.scriptures.models import Chapter, Translation, Verse
from app.modules.scriptures.service import _pick_translation
from app.modules.users.models import UserPreferences


def resolve_local_date(timezone_name: str, *, now_utc: datetime | None = None) -> date:
    current = now_utc or datetime.now(UTC)
    try:
        tz = ZoneInfo(timezone_name)
    except ZoneInfoNotFoundError:
        tz = ZoneInfo("Asia/Kolkata")
    return current.astimezone(tz).date()


def _format_verse_payload(verse: Verse, language: str) -> LessonVersePayload:
    chosen = _pick_translation(verse.translations, language)
    return LessonVersePayload(
        verse_id=verse.id,
        reference=f"{verse.chapter.chapter_number}.{verse.verse_number}",
        speaker=verse.speaker,
        sanskrit_text=verse.sanskrit_text,
        transliteration=verse.transliteration,
        translation=chosen.translation_text if chosen else None,
        translation_source=(
            f"{chosen.source_document.author_or_translator} "
            f"({chosen.source_document.license_type})"
            if chosen and chosen.source_document
            else None
        ),
    )


def _to_lesson_item(
    lesson: DailyLesson,
    *,
    language: str,
    progress_map: dict[UUID, LessonProgress] | None = None,
) -> DailyLessonItem:
    prog = (progress_map or {}).get(lesson.id)
    return DailyLessonItem(
        id=lesson.id,
        lesson_date=lesson.lesson_date,
        language=lesson.language,
        verse_id=lesson.verse_id,
        title=lesson.title,
        explanation=lesson.explanation,
        real_life_example=lesson.real_life_example,
        practical_action=lesson.practical_action,
        reflection_question=lesson.reflection_question,
        status=lesson.status,  # type: ignore[arg-type]
        completed=prog is not None,
        completed_at=prog.completed_at if prog else None,
        verse=_format_verse_payload(lesson.verse, language),
        created_at=lesson.created_at,
    )


def _build_generated_lesson_copy(verse: Verse, language: str, local_date: date) -> dict[str, str]:
    ref = f"{verse.chapter.chapter_number}.{verse.verse_number}"
    chosen = _pick_translation(verse.translations, language)
    snippet = (chosen.translation_text if chosen else "").strip()
    ch_title = (
        verse.chapter.localized_titles.get("english")
        or verse.chapter.title_iast
        or f"Chapter {verse.chapter.chapter_number}"
    )

    if language == "hi":
        return {
            "title": f"आज का चिंतन — गीता {ref} ({ch_title})",
            "explanation": (
                f"अध्याय {verse.chapter.chapter_number} का श्लोक {ref} हमें शांत और संतुलित "
                f"दृष्टिकोण से कर्तव्य निभाने की प्रेरणा देता है। {snippet}"
            ).strip(),
            "real_life_example": (
                "जब काम, परिवार या किसी अनिश्चित निर्णय का दबाव बढ़े, तब परिणाम की चिंता "
                "के बजाय अपने अगले सही कदम पर ध्यान केंद्रित करना मन को स्थिर रखता है।"
            ),
            "practical_action": (
                "आज एक महत्वपूर्ण कार्य चुनें और बिना किसी तनाव या तुलना के उसे पूरे मन से पूरा करें।"
            ),
            "reflection_question": "आज आप किस स्थिति में परिणाम की चिंता छोड़कर शांत कर्म चुन सकते हैं?",
        }
    if language == "hinglish":
        return {
            "title": f"Aaj Ka Chintan — Gita {ref} ({ch_title})",
            "explanation": (
                f"Bhagavad Gita {ref} humein sikhata hai ki mushkil ya busy dinon mein bhi "
                f"shant mann aur sahi intention ke saath apna karm kaise karein. {snippet}"
            ).strip(),
            "real_life_example": (
                "Jab expectations, logon ke reactions, ya career pressure stress badhate hain, "
                "tab apna focus sirf apne honest effort par rakhne se clarity milti hai."
            ),
            "practical_action": (
                "Aaj ke ek zimmedari bhare kaam ko bina overthinking aur "
                "comparison ke poora karein."
            ),
            "reflection_question": (
                "Aaj kaunsa ek kaam hai jise aap bina fruit ki chinta ke "
                "poore focus se kar sakte hain?"
            ),
        }
    return {
        "title": f"Daily Reflection — Bhagavad Gita {ref} ({ch_title})",
        "explanation": (
            f"Verse {ref} from {ch_title} invites us to ground daily decisions in steadiness "
            f"and clarity rather than reactive anxiety. {snippet}"
        ).strip(),
        "real_life_example": (
            "When expectations from work or relationships feel heavy, stepping back to focus on "
            "sincere effort rather than others' reactions restores inner balance."
        ),
        "practical_action": (
            f"Re-read Bhagavad Gita {ref} once slowly today and carry one calm intention "
            "into your next conversation or task."
        ),
        "reflection_question": (
            f"Where today can you apply the steadiness of Gita {ref} ({local_date.isoformat()})?"
        ),
    }


async def _load_lesson_with_verse(db: AsyncSession, lesson_id: UUID) -> DailyLesson | None:
    return (
        await db.execute(
            select(DailyLesson)
            .where(DailyLesson.id == lesson_id)
            .options(
                selectinload(DailyLesson.verse).selectinload(Verse.chapter),
                selectinload(DailyLesson.verse)
                .selectinload(Verse.translations)
                .selectinload(Translation.source_document),
            )
        )
    ).scalar_one_or_none()


async def _load_user_progress_map(
    db: AsyncSession, *, user_id: UUID | None, lesson_ids: list[UUID]
) -> dict[UUID, LessonProgress]:
    if user_id is None or not lesson_ids:
        return {}
    rows = (
        await db.execute(
            select(LessonProgress).where(
                LessonProgress.user_id == user_id,
                LessonProgress.lesson_id.in_(lesson_ids),
            )
        )
    ).scalars().all()
    return {row.lesson_id: row for row in rows}


async def get_today_lesson(
    db: AsyncSession,
    *,
    user: User | None,
    settings: Settings,
    timezone_override: str | None = None,
    language_override: str | None = None,
    now_utc: datetime | None = None,
) -> DailyLessonItem:
    tz_name = timezone_override or settings.default_timezone
    lang = language_override or settings.default_language

    if user is not None:
        prefs = (
            await db.execute(select(UserPreferences).where(UserPreferences.user_id == user.id))
        ).scalar_one_or_none()
        if prefs is not None:
            if timezone_override is None:
                tz_name = prefs.timezone
            if language_override is None:
                lang = prefs.preferred_language

    target_date = resolve_local_date(tz_name, now_utc=now_utc)

    # 1. Exact published lesson matching (local_date, lang) or fallback (local_date, 'en')
    for candidate_lang in list(dict.fromkeys([lang, "en"])):
        lesson = (
            await db.execute(
                select(DailyLesson)
                .where(
                    DailyLesson.lesson_date == target_date,
                    DailyLesson.language == candidate_lang,
                    DailyLesson.status == "published",
                )
                .options(
                    selectinload(DailyLesson.verse).selectinload(Verse.chapter),
                    selectinload(DailyLesson.verse)
                    .selectinload(Verse.translations)
                    .selectinload(Translation.source_document),
                )
            )
        ).scalar_one_or_none()
        if lesson is not None:
            pmap = await _load_user_progress_map(
                db, user_id=user.id if user else None, lesson_ids=[lesson.id]
            )
            return _to_lesson_item(lesson, language=lang, progress_map=pmap)

    # 2. Auto-materialize deterministic daily reflection from verified corpus for target_date
    verified_ids = (
        await db.execute(
            select(Verse.id)
            .join(Chapter, Verse.chapter_id == Chapter.id)
            .where(Verse.text_status == "verified")
            .order_by(Chapter.chapter_number, Verse.verse_number)
        )
    ).scalars().all()
    if verified_ids:
        digest = hashlib.sha256(target_date.isoformat().encode("utf-8")).digest()
        chosen_vid = verified_ids[int.from_bytes(digest[:4], "big") % len(verified_ids)]
        verse = (
            await db.execute(
                select(Verse)
                .where(Verse.id == chosen_vid)
                .options(
                    selectinload(Verse.chapter),
                    selectinload(Verse.translations).selectinload(Translation.source_document),
                )
            )
        ).scalar_one()
        copy_fields = _build_generated_lesson_copy(verse, lang, target_date)
        generated = DailyLesson(
            lesson_date=target_date,
            language=lang,
            verse_id=verse.id,
            status="published",
            **copy_fields,
        )
        try:
            db.add(generated)
            await db.commit()
            loaded = await _load_lesson_with_verse(db, generated.id)
        except IntegrityError:
            await db.rollback()
            loaded = (
                await db.execute(
                    select(DailyLesson)
                    .where(
                        DailyLesson.lesson_date == target_date,
                        DailyLesson.language == lang,
                    )
                    .options(
                        selectinload(DailyLesson.verse).selectinload(Verse.chapter),
                        selectinload(DailyLesson.verse)
                        .selectinload(Verse.translations)
                        .selectinload(Translation.source_document),
                    )
                )
            ).scalar_one_or_none()
        if loaded is not None:
            pmap = await _load_user_progress_map(
                db, user_id=user.id if user else None, lesson_ids=[loaded.id]
            )
            return _to_lesson_item(loaded, language=lang, progress_map=pmap)

    # 3. Fallback to most recent published lesson if corpus had none
    latest = (
        await db.execute(
            select(DailyLesson)
            .where(DailyLesson.status == "published")
            .order_by(DailyLesson.lesson_date.desc())
            .limit(1)
            .options(
                selectinload(DailyLesson.verse).selectinload(Verse.chapter),
                selectinload(DailyLesson.verse)
                .selectinload(Verse.translations)
                .selectinload(Translation.source_document),
            )
        )
    ).scalar_one_or_none()
    if latest is None:
        raise AppError(
            code="lesson_not_found",
            message="No daily lessons are available yet.",
            status_code=status.HTTP_404_NOT_FOUND,
        )
    pmap = await _load_user_progress_map(
        db, user_id=user.id if user else None, lesson_ids=[latest.id]
    )
    return _to_lesson_item(latest, language=lang, progress_map=pmap)


async def list_published_lessons(
    db: AsyncSession,
    *,
    user: User | None,
    language: str | None = None,
    limit: int = 20,
    offset: int = 0,
) -> PaginatedLessons:
    filters = [DailyLesson.status == "published"]
    if language:
        filters.append(DailyLesson.language == language)

    total = int(
        (await db.execute(select(func.count(DailyLesson.id)).where(*filters))).scalar_one()
    )
    rows = (
        await db.execute(
            select(DailyLesson)
            .where(*filters)
            .order_by(DailyLesson.lesson_date.desc(), DailyLesson.created_at.desc())
            .offset(offset)
            .limit(limit)
            .options(
                selectinload(DailyLesson.verse).selectinload(Verse.chapter),
                selectinload(DailyLesson.verse)
                .selectinload(Verse.translations)
                .selectinload(Translation.source_document),
            )
        )
    ).scalars().all()
    pmap = await _load_user_progress_map(
        db,
        user_id=user.id if user else None,
        lesson_ids=[r.id for r in rows],
    )
    return PaginatedLessons(
        items=[_to_lesson_item(r, language=r.language, progress_map=pmap) for r in rows],
        total=total,
        limit=limit,
        offset=offset,
    )


async def get_lesson_detail(
    db: AsyncSession,
    *,
    lesson_id: UUID,
    user: User | None,
) -> DailyLessonItem:
    lesson = await _load_lesson_with_verse(db, lesson_id)
    if lesson is None or lesson.status != "published":
        raise AppError(
            code="lesson_not_found",
            message="Published daily lesson not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )
    pmap = await _load_user_progress_map(
        db, user_id=user.id if user else None, lesson_ids=[lesson.id]
    )
    return _to_lesson_item(lesson, language=lesson.language, progress_map=pmap)


async def mark_lesson_complete(
    db: AsyncSession,
    *,
    user: User,
    lesson_id: UUID,
) -> LessonCompletionResponse:
    lesson = (
        await db.execute(
            select(DailyLesson).where(
                DailyLesson.id == lesson_id, DailyLesson.status == "published"
            )
        )
    ).scalar_one_or_none()
    if lesson is None:
        raise AppError(
            code="lesson_not_found",
            message="Published daily lesson not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )

    existing = (
        await db.execute(
            select(LessonProgress).where(
                LessonProgress.user_id == user.id,
                LessonProgress.lesson_id == lesson_id,
            )
        )
    ).scalar_one_or_none()
    if existing is not None:
        return LessonCompletionResponse(
            lesson_id=existing.lesson_id,
            completed_at=existing.completed_at,
        )

    prog = LessonProgress(user_id=user.id, lesson_id=lesson_id, status="completed")
    db.add(prog)
    await db.flush()
    await record_audit_event(
        db,
        actor_user_id=user.id,
        action="lessons.completed",
        target_type="daily_lesson",
        target_id=str(lesson_id),
        metadata={"lesson_date": lesson.lesson_date.isoformat()},
    )
    await db.commit()
    await db.refresh(prog)
    return LessonCompletionResponse(
        lesson_id=prog.lesson_id,
        completed_at=prog.completed_at,
    )


async def get_user_lesson_progress(
    db: AsyncSession,
    *,
    user: User,
    settings: Settings,
) -> UserLessonProgressSummary:
    prefs = (
        await db.execute(select(UserPreferences).where(UserPreferences.user_id == user.id))
    ).scalar_one_or_none()
    tz_name = prefs.timezone if prefs else settings.default_timezone
    today = resolve_local_date(tz_name)

    rows = (
        await db.execute(
            select(LessonProgress)
            .where(LessonProgress.user_id == user.id)
            .order_by(LessonProgress.completed_at.desc())
            .options(
                selectinload(LessonProgress.lesson)
                .selectinload(DailyLesson.verse)
                .selectinload(Verse.chapter)
            )
        )
    ).scalars().all()

    completed_dates = {r.lesson.lesson_date for r in rows if r.lesson is not None}
    streak = 0
    cursor = today if today in completed_dates else (today - timedelta(days=1))
    while cursor in completed_dates:
        streak += 1
        cursor = cursor - timedelta(days=1)

    items = [
        LessonProgressEntry(
            lesson_id=r.lesson_id,
            lesson_date=r.lesson.lesson_date,
            language=r.lesson.language,
            title=r.lesson.title,
            verse_reference=f"{r.lesson.verse.chapter.chapter_number}.{r.lesson.verse.verse_number}",
            status="completed",
            completed_at=r.completed_at,
        )
        for r in rows
        if r.lesson is not None and r.lesson.verse is not None
    ]
    return UserLessonProgressSummary(
        total_completed=len(items),
        current_streak_days=streak,
        items=items,
    )


async def list_bookmarks(
    db: AsyncSession,
    *,
    user: User,
    settings: Settings,
    preferred_language: str = "en",
) -> list[BookmarkItem]:
    rows = (
        await db.execute(
            select(Bookmark)
            .where(Bookmark.user_id == user.id)
            .order_by(Bookmark.created_at.desc())
            .options(
                selectinload(Bookmark.verse).selectinload(Verse.chapter),
                selectinload(Bookmark.verse)
                .selectinload(Verse.translations)
                .selectinload(Translation.source_document),
            )
        )
    ).scalars().all()
    items: list[BookmarkItem] = []
    for row in rows:
        if row.verse is None:
            continue
        vp = _format_verse_payload(row.verse, preferred_language)
        plain_note = (
            decrypt_user_text(
                row.note,
                settings=settings,
                user_id=user.id,
                purpose="bookmark_note",
            )
            if row.note
            else None
        )
        items.append(
            BookmarkItem(
                id=row.id,
                verse_id=row.verse_id,
                reference=vp.reference,
                speaker=vp.speaker,
                sanskrit_text=vp.sanskrit_text,
                transliteration=vp.transliteration,
                translation=vp.translation,
                translation_source=vp.translation_source,
                note=plain_note,
                created_at=row.created_at,
            )
        )
    return items


async def upsert_bookmark(
    db: AsyncSession,
    *,
    user: User,
    payload: CreateBookmarkRequest,
    settings: Settings,
    preferred_language: str = "en",
) -> BookmarkItem:
    verse = (
        await db.execute(
            select(Verse)
            .where(Verse.id == payload.verse_id, Verse.text_status == "verified")
            .options(
                selectinload(Verse.chapter),
                selectinload(Verse.translations).selectinload(Translation.source_document),
            )
        )
    ).scalar_one_or_none()
    if verse is None:
        raise AppError(
            code="verse_not_found",
            message="Verified verse not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )

    encrypted_note = (
        encrypt_user_text(
            payload.note,
            settings=settings,
            user_id=user.id,
            purpose="bookmark_note",
        )
        if payload.note is not None
        else None
    )

    existing = (
        await db.execute(
            select(Bookmark).where(Bookmark.user_id == user.id, Bookmark.verse_id == verse.id)
        )
    ).scalar_one_or_none()
    if existing is None:
        existing = Bookmark(user_id=user.id, verse_id=verse.id, note=encrypted_note)
        db.add(existing)
    elif payload.note is not None:
        existing.note = encrypted_note

    await db.commit()
    await db.refresh(existing)
    vp = _format_verse_payload(verse, preferred_language)
    plain_note = (
        decrypt_user_text(
            existing.note,
            settings=settings,
            user_id=user.id,
            purpose="bookmark_note",
        )
        if existing.note
        else None
    )
    return BookmarkItem(
        id=existing.id,
        verse_id=verse.id,
        reference=vp.reference,
        speaker=vp.speaker,
        sanskrit_text=vp.sanskrit_text,
        transliteration=vp.transliteration,
        translation=vp.translation,
        translation_source=vp.translation_source,
        note=plain_note,
        created_at=existing.created_at,
    )


async def delete_bookmark(
    db: AsyncSession,
    *,
    user: User,
    verse_id: UUID,
) -> None:
    existing = (
        await db.execute(
            select(Bookmark).where(Bookmark.user_id == user.id, Bookmark.verse_id == verse_id)
        )
    ).scalar_one_or_none()
    if existing is None:
        raise AppError(
            code="bookmark_not_found",
            message="Bookmark not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )
    await db.delete(existing)
    await db.commit()


async def admin_list_lessons(
    db: AsyncSession, *, limit: int = 50, offset: int = 0
) -> PaginatedLessons:
    total = int((await db.execute(select(func.count(DailyLesson.id)))).scalar_one())
    rows = (
        await db.execute(
            select(DailyLesson)
            .order_by(DailyLesson.lesson_date.desc(), DailyLesson.language)
            .offset(offset)
            .limit(limit)
            .options(
                selectinload(DailyLesson.verse).selectinload(Verse.chapter),
                selectinload(DailyLesson.verse)
                .selectinload(Verse.translations)
                .selectinload(Translation.source_document),
            )
        )
    ).scalars().all()
    return PaginatedLessons(
        items=[_to_lesson_item(r, language=r.language) for r in rows],
        total=total,
        limit=limit,
        offset=offset,
    )


async def admin_create_lesson(
    db: AsyncSession,
    *,
    payload: AdminCreateLessonRequest,
    admin_user: User,
) -> DailyLessonItem:
    verse = (
        await db.execute(
            select(Verse).where(Verse.id == payload.verse_id, Verse.text_status == "verified")
        )
    ).scalar_one_or_none()
    if verse is None:
        raise AppError(
            code="verse_not_found",
            message="Verified verse not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )

    dup = (
        await db.execute(
            select(DailyLesson.id).where(
                DailyLesson.lesson_date == payload.lesson_date,
                DailyLesson.language == payload.language,
            )
        )
    ).scalar_one_or_none()
    if dup is not None:
        raise AppError(
            code="lesson_already_exists",
            message="A daily lesson already exists for this date and language.",
            status_code=status.HTTP_409_CONFLICT,
        )

    lesson = DailyLesson(
        lesson_date=payload.lesson_date,
        language=payload.language,
        verse_id=payload.verse_id,
        title=payload.title.strip(),
        explanation=payload.explanation.strip(),
        real_life_example=payload.real_life_example.strip(),
        practical_action=payload.practical_action.strip(),
        reflection_question=payload.reflection_question.strip(),
        status=payload.status,
    )
    db.add(lesson)
    await db.flush()
    await record_audit_event(
        db,
        actor_user_id=admin_user.id,
        action="admin.lesson_created",
        target_type="daily_lesson",
        target_id=str(lesson.id),
        metadata={
            "lesson_date": lesson.lesson_date.isoformat(),
            "language": lesson.language,
            "status": lesson.status,
        },
    )
    await db.commit()
    loaded = await _load_lesson_with_verse(db, lesson.id)
    assert loaded is not None
    return _to_lesson_item(loaded, language=loaded.language)


async def admin_update_lesson(
    db: AsyncSession,
    *,
    lesson_id: UUID,
    payload: AdminUpdateLessonRequest,
    admin_user: User,
) -> DailyLessonItem:
    lesson = await _load_lesson_with_verse(db, lesson_id)
    if lesson is None:
        raise AppError(
            code="lesson_not_found",
            message="Daily lesson not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )

    if payload.verse_id is not None:
        v = (
            await db.execute(
                select(Verse).where(Verse.id == payload.verse_id, Verse.text_status == "verified")
            )
        ).scalar_one_or_none()
        if v is None:
            raise AppError(
                code="verse_not_found",
                message="Verified verse not found.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        lesson.verse_id = payload.verse_id

    editable_fields = (
        "title",
        "explanation",
        "real_life_example",
        "practical_action",
        "reflection_question",
    )
    for field in editable_fields:
        val = getattr(payload, field)
        if val is not None:
            setattr(lesson, field, val.strip())

    await record_audit_event(
        db,
        actor_user_id=admin_user.id,
        action="admin.lesson_updated",
        target_type="daily_lesson",
        target_id=str(lesson.id),
    )
    await db.commit()
    loaded = await _load_lesson_with_verse(db, lesson.id)
    assert loaded is not None
    return _to_lesson_item(loaded, language=loaded.language)


async def admin_set_lesson_status(
    db: AsyncSession,
    *,
    lesson_id: UUID,
    new_status: str,
    admin_user: User,
) -> DailyLessonItem:
    lesson = await _load_lesson_with_verse(db, lesson_id)
    if lesson is None:
        raise AppError(
            code="lesson_not_found",
            message="Daily lesson not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )
    lesson.status = new_status
    await record_audit_event(
        db,
        actor_user_id=admin_user.id,
        action="admin.lesson_publish_updated",
        target_type="daily_lesson",
        target_id=str(lesson.id),
        metadata={"status": new_status},
    )
    await db.commit()
    loaded = await _load_lesson_with_verse(db, lesson.id)
    assert loaded is not None
    return _to_lesson_item(loaded, language=loaded.language)
