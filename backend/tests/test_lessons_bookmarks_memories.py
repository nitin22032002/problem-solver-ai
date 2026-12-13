from datetime import UTC, datetime
from uuid import UUID

from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.ai.providers.llm import MockLLMProvider
from app.core.config import Settings
from app.modules.auth.models import User
from app.modules.conversations.models import ConversationSummary
from app.modules.lessons.service import resolve_local_date
from tests.test_scripture_qa import _seed_two_verified_chapters


async def _register_user(
    client: AsyncClient, username: str, *, timezone: str = "Asia/Kolkata"
) -> tuple[dict[str, str], str]:
    resp = await client.post(
        "/api/v1/auth/register",
        json={
            "username": username,
            "password": "StrongPassword123!",
            "display_name": username.title(),
            "timezone": timezone,
        },
    )
    assert resp.status_code == 201
    data = resp.json()
    return {"Authorization": f"Bearer {data['access_token']}"}, data["user"]["id"]


async def test_daily_lessons_timezone_admin_and_progress(
    client: AsyncClient,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    # Timezone boundary: 2026-12-13 20:00 UTC is still Dec 13 in New York, Dec 14 in Kolkata
    utc_instant = datetime(2026, 12, 13, 20, 0, tzinfo=UTC)
    ny_date = resolve_local_date("America/New_York", now_utc=utc_instant)
    ist_date = resolve_local_date("Asia/Kolkata", now_utc=utc_instant)
    assert ny_date.isoformat() == "2026-12-13"
    assert ist_date.isoformat() == "2026-12-14"

    _ch2_id, v2_47_id, _ch3_id = await _seed_two_verified_chapters(client, db_session_factory)
    user_headers, _ = await _register_user(client, "lesson_reader", timezone="America/New_York")

    # Non-admin cannot create lessons
    forbidden = await client.post(
        "/api/v1/admin/lessons",
        headers=user_headers,
        json={
            "lesson_date": resolve_local_date("America/New_York").isoformat(),
            "language": "en",
            "verse_id": v2_47_id,
            "title": "Unauthorized Lesson",
            "explanation": "Explanation longer than ten chars.",
            "real_life_example": "Example text",
            "practical_action": "Action text",
            "reflection_question": "Question text?",
        },
    )
    assert forbidden.status_code == 403

    # Promote an admin to manage daily lessons
    admin_headers, admin_uid = await _register_user(client, "lesson_admin")
    async with db_session_factory() as session:
        adm = (await session.execute(select(User).where(User.id == UUID(admin_uid)))).scalar_one()
        adm.role = "admin"
        await session.commit()

    ny_today = resolve_local_date("America/New_York").isoformat()
    created = await client.post(
        "/api/v1/admin/lessons",
        headers=admin_headers,
        json={
            "lesson_date": ny_today,
            "language": "en",
            "verse_id": v2_47_id,
            "title": "Acting Without Fear of Outcome",
            "explanation": "Gita 2.47 focuses energy on present action rather than fruit anxiety.",
            "real_life_example": "Preparing thoughtfully for a difficult presentation.",
            "practical_action": "Write down the single step within your control today.",
            "reflection_question": "Where are you letting outcome worry steal focus?",
            "status": "draft",
        },
    )
    assert created.status_code == 201
    lesson_id = created.json()["id"]

    # Update & publish lesson
    upd = await client.patch(
        f"/api/v1/admin/lessons/{lesson_id}",
        headers=admin_headers,
        json={"title": "Steady Effort Today"},
    )
    assert upd.status_code == 200
    assert upd.json()["title"] == "Steady Effort Today"

    pub = await client.post(
        f"/api/v1/admin/lessons/{lesson_id}/publish",
        headers=admin_headers,
        json={"status": "published"},
    )
    assert pub.status_code == 200
    assert pub.json()["status"] == "published"

    # User gets published lesson for today, marks complete idempotently, and checks progress
    today_resp = await client.get("/api/v1/lessons/today", headers=user_headers)
    assert today_resp.status_code == 200
    assert today_resp.json()["id"] == lesson_id
    assert today_resp.json()["completed"] is False

    comp1 = await client.post(f"/api/v1/lessons/{lesson_id}/complete", headers=user_headers)
    assert comp1.status_code == 200
    assert comp1.json()["status"] == "completed"

    comp2 = await client.post(f"/api/v1/lessons/{lesson_id}/complete", headers=user_headers)
    assert comp2.status_code == 200
    assert comp2.json()["completed_at"] == comp1.json()["completed_at"]

    progress = await client.get("/api/v1/users/me/lesson-progress", headers=user_headers)
    assert progress.status_code == 200
    assert progress.json()["total_completed"] == 1
    assert progress.json()["current_streak_days"] >= 1


async def test_bookmarks_crud_and_idempotency(
    client: AsyncClient,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    _ch2_id, v2_47_id, _ch3_id = await _seed_two_verified_chapters(client, db_session_factory)
    headers, _ = await _register_user(client, "bookmark_user")

    b1 = await client.post(
        "/api/v1/users/me/bookmarks",
        headers=headers,
        json={"verse_id": v2_47_id, "note": "Keep this close before exams"},
    )
    assert b1.status_code == 201
    assert b1.json()["reference"] == "2.47"

    # Updating note on same verse is idempotent
    b2 = await client.post(
        "/api/v1/users/me/bookmarks",
        headers=headers,
        json={"verse_id": v2_47_id, "note": "Updated note"},
    )
    assert b2.status_code == 201
    assert b2.json()["note"] == "Updated note"

    listed = await client.get("/api/v1/users/me/bookmarks", headers=headers)
    assert listed.status_code == 200
    assert len(listed.json()) == 1

    deleted = await client.delete(f"/api/v1/users/me/bookmarks/{v2_47_id}", headers=headers)
    assert deleted.status_code == 204
    listed_after = await client.get("/api/v1/users/me/bookmarks", headers=headers)
    assert listed_after.json() == []


async def test_memory_consent_prompt_exclusion_and_purge(
    client: AsyncClient,
    db_session_factory: async_sessionmaker[AsyncSession],
    test_settings: Settings,
    monkeypatch,
) -> None:
    test_settings.ai_provider = "mock"
    await _seed_two_verified_chapters(client, db_session_factory)

    headers_a, uid_a = await _register_user(client, "memory_user_a")
    headers_b, _ = await _register_user(client, "memory_user_b")

    # Start a conversation for user A
    conv_resp = await client.post(
        "/api/v1/conversations", headers=headers_a, json={"language": "en"}
    )
    conv_id = conv_resp.json()["id"]

    # Create 1 approved memory and 1 unapproved memory
    approved_mem = await client.post(
        "/api/v1/users/me/memories",
        headers=headers_a,
        json={
            "memory_type": "goal",
            "content": "APPROVED_MARKER: Preparing for civil services calmly",
            "user_approved": True,
        },
    )
    assert approved_mem.status_code == 201
    approved_id = approved_mem.json()["id"]

    unapproved_mem = await client.post(
        "/api/v1/users/me/memories",
        headers=headers_a,
        json={
            "memory_type": "ongoing_context",
            "content": "UNAPPROVED_MARKER: Do not inject before consent",
            "source_conversation_id": conv_id,
            "user_approved": False,
        },
    )
    assert unapproved_mem.status_code == 201

    # Capture prompts sent to LLMProvider
    captured_prompts: list[str] = []
    orig_generate = MockLLMProvider.generate_json

    async def spy_generate(
        self, *, system_prompt, user_prompt, temperature=0.3, max_output_tokens=1200
    ):
        captured_prompts.append(user_prompt)
        return await orig_generate(
            self,
            system_prompt=system_prompt,
            user_prompt=user_prompt,
            temperature=temperature,
            max_output_tokens=max_output_tokens,
        )

    monkeypatch.setattr(MockLLMProvider, "generate_json", spy_generate)

    # Turn 1: memory_enabled=True -> approved memory IS included, unapproved is NOT
    r1 = await client.post(
        f"/api/v1/conversations/{conv_id}/messages",
        headers=headers_a,
        json={"content": "What does 2.47 teach about exam stress?", "stream": False},
    )
    assert r1.status_code == 200
    assert "APPROVED_MARKER" in captured_prompts[-1]
    assert "UNAPPROVED_MARKER" not in captured_prompts[-1]

    # Disable memory_enabled -> Turn 2 must exclude ALL saved memories
    toggle = await client.patch(
        "/api/v1/users/me/memory-settings",
        headers=headers_a,
        json={"memory_enabled": False},
    )
    assert toggle.status_code == 200
    assert toggle.json()["memory_enabled"] is False

    r2 = await client.post(
        f"/api/v1/conversations/{conv_id}/messages",
        headers=headers_a,
        json={"content": "What does 2.47 teach today?", "stream": False},
    )
    assert r2.status_code == 200
    assert "APPROVED_MARKER" not in captured_prompts[-1]
    assert "UNAPPROVED_MARKER" not in captured_prompts[-1]

    # IDOR check: user B cannot edit or delete user A's memory
    assert (
        await client.patch(
            f"/api/v1/users/me/memories/{approved_id}",
            headers=headers_b,
            json={"content": "Hijacked"},
        )
    ).status_code == 404
    assert (
        await client.delete(f"/api/v1/users/me/memories/{approved_id}", headers=headers_b)
    ).status_code == 404

    # Seed a derived ConversationSummary and delete memory -> summary must be purged
    async with db_session_factory() as session:
        session.add(
            ConversationSummary(
                conversation_id=UUID(conv_id),
                summary="Derived summary containing user context",
            )
        )
        await session.commit()

    del_resp = await client.delete(f"/api/v1/users/me/memories/{approved_id}", headers=headers_a)
    assert del_resp.status_code == 204

    async with db_session_factory() as session:
        rem = (
            await session.execute(
                select(ConversationSummary).where(
                    ConversationSummary.conversation_id == UUID(conv_id)
                )
            )
        ).scalars().all()
        assert rem == []
