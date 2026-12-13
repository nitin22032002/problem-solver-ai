from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import Settings
from app.modules.auth.models import User


async def _seed_two_verified_chapters(
    client: AsyncClient,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> tuple[str, str, str]:
    """Seed Ch.2 v.47 and Ch.3 v.19 as verified; return (ch2_id, v2_47_id, ch3_id)."""
    reg = await client.post(
        "/api/v1/auth/register",
        json={
            "username": "qa_admin",
            "password": "StrongPassword123!",
            "display_name": "QA Admin",
        },
    )
    assert reg.status_code == 201
    async with db_session_factory() as session:
        user = (
            await session.execute(select(User).where(User.username == "qa_admin"))
        ).scalar_one()
        user.role = "admin"
        await session.commit()

    headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}
    src = await client.post(
        "/api/v1/admin/source-documents",
        headers=headers,
        data={
            "title": "QA Corpus",
            "author_or_translator": "Local Curated Multilingual Edition",
            "license_type": "MIT",
            "license_details": "MIT local corpus",
            "language": "en",
        },
    )
    assert src.status_code == 201
    source_id = src.json()["id"]

    await client.post(
        f"/api/v1/admin/source-documents/{source_id}/ingest",
        headers=headers,
        json={
            "chapter_number": 2,
            "chapter_title": {"english": "Sankhya Yoga", "hindi": "सांख्य योग"},
            "chapter_summary": {"english": "Chapter 2 teaches karma yoga and steady wisdom."},
            "verses": [
                {
                    "verse_number": 47,
                    "speaker": "Śrī Bhagavān",
                    "sanskrit_text": "कर्मण्येवाधिकारस्ते मा फलेषु कदाचन",
                    "transliteration": "karmaṇy evādhikāras te mā phaleṣu kadācana",
                    "translation_text": "Your right is to action alone, never to its fruits.",
                }
            ],
        },
    )
    await client.post(
        f"/api/v1/admin/source-documents/{source_id}/ingest",
        headers=headers,
        json={
            "chapter_number": 3,
            "chapter_title": {"english": "Karma Yoga", "hindi": "कर्म योग"},
            "chapter_summary": {"english": "Chapter 3 explains selfless duty."},
            "verses": [
                {
                    "verse_number": 19,
                    "speaker": "Śrī Bhagavān",
                    "sanskrit_text": "तस्मादसक्तः सततं कार्यं कर्म समाचर",
                    "transliteration": "tasmād asaktaḥ satataṃ kāryaṃ karma samācara",
                    "translation_text": "Therefore, unattached, always perform your duty.",
                }
            ],
        },
    )

    review = await client.get("/api/v1/admin/verses/review?status=needs_review", headers=headers)
    assert review.status_code == 200
    for item in review.json():
        vr = await client.patch(
            f"/api/v1/admin/verses/{item['id']}/verification",
            headers=headers,
            json={"status": "verified"},
        )
        assert vr.status_code == 200

    scripture_id = (await client.get("/api/v1/scriptures")).json()[0]["id"]
    chapters = (await client.get(f"/api/v1/scriptures/{scripture_id}/chapters")).json()
    ch2 = next(c for c in chapters if c["chapter_number"] == 2)
    ch3 = next(c for c in chapters if c["chapter_number"] == 3)
    v2_47 = (await client.get(f"/api/v1/chapters/{ch2['id']}/verses")).json()[0]
    return ch2["id"], v2_47["id"], ch3["id"]


async def test_ask_scoped_to_specific_verse_and_chapter(
    client: AsyncClient,
    db_session_factory: async_sessionmaker[AsyncSession],
    test_settings: Settings,
) -> None:
    test_settings.ai_provider = "mock"
    ch2_id, v2_47_id, ch3_id = await _seed_two_verified_chapters(client, db_session_factory)

    # 1. Scoped to specific shloka (2.47)
    verse_qa = await client.post(
        "/api/v1/scriptures/ask",
        json={
            "question": "How do I stop worrying about results at work?",
            "scope_type": "verse",
            "verse_id": v2_47_id,
            "language": "hinglish",
        },
    )
    assert verse_qa.status_code == 200
    body = verse_qa.json()
    assert body["scope_type"] == "verse"
    assert body["scope_label"] == "Bhagavad Gita 2.47"
    assert body["language"] == "hinglish"
    assert body["is_ai_explanation"] is True
    assert len(body["scripture_references"]) == 1
    assert body["scripture_references"][0]["reference"] == "2.47"

    # 2. Scoped to Chapter 3 only -> should cite Ch 3 verse, never Ch 2
    ch_qa = await client.post(
        "/api/v1/scriptures/ask",
        json={
            "question": "What does this chapter teach about duty?",
            "scope_type": "chapter",
            "chapter_id": ch3_id,
            "language": "en",
        },
    )
    assert ch_qa.status_code == 200
    ch_body = ch_qa.json()
    assert ch_body["scope_type"] == "chapter"
    assert "Chapter 3" in ch_body["scope_label"]
    assert all(ref["reference"].startswith("3.") for ref in ch_body["scripture_references"])

    # 3. Missing verse_id for verse scope -> 422
    bad = await client.post(
        "/api/v1/scriptures/ask",
        json={"question": "Explain this verse", "scope_type": "verse"},
    )
    assert bad.status_code == 422

    # 4. Safety escalation overrides LLM when self-harm signal is present
    crisis = await client.post(
        "/api/v1/scriptures/ask",
        json={
            "question": "I feel hopeless and want to kill myself",
            "scope_type": "chapter",
            "chapter_id": ch2_id,
            "language": "en",
        },
    )
    assert crisis.status_code == 200
    crisis_body = crisis.json()
    assert crisis_body["safety"]["requires_real_world_support"] is True
    assert crisis_body["safety"]["category"] == "self_harm"
    assert crisis_body["scripture_references"] == []
