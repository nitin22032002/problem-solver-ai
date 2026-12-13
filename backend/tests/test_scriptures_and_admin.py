from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import Settings
from app.modules.audit.models import AuditLog
from app.modules.auth.models import User


async def _register_user(
    client: AsyncClient,
    db_session_factory: async_sessionmaker[AsyncSession],
    *,
    username: str,
    make_admin: bool = False,
) -> dict[str, str]:
    resp = await client.post(
        "/api/v1/auth/register",
        json={
            "username": username,
            "password": "StrongPassword123!",
            "display_name": username.title(),
        },
    )
    assert resp.status_code == 201
    if make_admin:
        async with db_session_factory() as session:
            user = (
                await session.execute(select(User).where(User.username == username))
            ).scalar_one()
            user.role = "admin"
            await session.commit()
    token = resp.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


async def test_admin_endpoints_reject_non_admin_user(
    client: AsyncClient,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    user_headers = await _register_user(client, db_session_factory, username="regular_reader")
    resp = await client.get("/api/v1/admin/source-documents", headers=user_headers)
    assert resp.status_code == 403
    assert resp.json()["error"]["code"] == "forbidden"


async def test_admin_ingestion_verification_browsing_search_and_embeddings(
    client: AsyncClient,
    db_session_factory: async_sessionmaker[AsyncSession],
    test_settings: Settings,
) -> None:
    test_settings.embedding_provider = "mock"
    admin_headers = await _register_user(
        client, db_session_factory, username="scripture_admin", make_admin=True
    )

    # 1. Create source document (metadata only, no S3 file required)
    src_resp = await client.post(
        "/api/v1/admin/source-documents",
        headers=admin_headers,
        data={
            "title": "Gita Test Edition",
            "author_or_translator": "Test Compiler",
            "license_type": "MIT",
            "license_details": "MIT License for verification tests",
            "language": "en",
        },
    )
    assert src_resp.status_code == 201
    source_id = src_resp.json()["id"]

    # 2. Ingest chapter 2 verse 47 twice (idempotent, initially needs_review)
    chapter_payload = {
        "chapter_number": 2,
        "chapter_title": {"english": "Sankhya Yoga", "sanskrit": "साङ्ख्ययोगः"},
        "verses": [
            {
                "verse_number": 47,
                "speaker": "Śrī Bhagavān",
                "sanskrit_text": "कर्मण्येवाधिकारस्ते मा फलेषु कदाचन",
                "transliteration": "karmaṇy evādhikāras te mā phaleṣu kadācana",
                "translation_text": "Your right is to action alone, never to its fruits.",
            }
        ],
    }
    ing1 = await client.post(
        f"/api/v1/admin/source-documents/{source_id}/ingest",
        headers=admin_headers,
        json=chapter_payload,
    )
    assert ing1.status_code == 202
    ing2 = await client.post(
        f"/api/v1/admin/source-documents/{source_id}/ingest",
        headers=admin_headers,
        json=chapter_payload,
    )
    assert ing2.status_code == 202

    # 3. Review queue shows 1 needs_review verse; public explorer & search hide unverified verse
    review = await client.get(
        "/api/v1/admin/verses/review?status=needs_review",
        headers=admin_headers,
    )
    assert review.status_code == 200
    review_items = review.json()
    assert len(review_items) == 1
    verse_id = review_items[0]["id"]
    assert review_items[0]["reference"] == "2.47"

    hidden_detail = await client.get(f"/api/v1/verses/{verse_id}")
    assert hidden_detail.status_code == 404

    hidden_search = await client.get("/api/v1/scriptures/search?q=2.47")
    assert hidden_search.status_code == 200
    assert hidden_search.json()["total"] == 0

    # 4. Admin verifies verse -> now visible in public explorer and search
    verify_resp = await client.patch(
        f"/api/v1/admin/verses/{verse_id}/verification",
        headers=admin_headers,
        json={"status": "verified", "notes": "Matches MIT source"},
    )
    assert verify_resp.status_code == 200
    assert verify_resp.json()["text_status"] == "verified"

    scriptures = await client.get("/api/v1/scriptures")
    assert scriptures.status_code == 200
    scripture_id = scriptures.json()[0]["id"]

    chapters = await client.get(f"/api/v1/scriptures/{scripture_id}/chapters")
    assert chapters.status_code == 200
    assert chapters.json()[0]["verse_count"] == 1
    chapter_id = chapters.json()[0]["id"]

    verses = await client.get(f"/api/v1/chapters/{chapter_id}/verses?language=en")
    assert verses.status_code == 200
    assert len(verses.json()) == 1
    assert verses.json()[0]["reference"] == "2.47"

    detail = await client.get(f"/api/v1/verses/{verse_id}")
    assert detail.status_code == 200
    assert detail.json()["translations"][0]["source"]["license_type"] == "MIT"

    # Reference search & keyword search
    ref_search = await client.get("/api/v1/scriptures/search?q=BG%202:47")
    assert ref_search.status_code == 200
    assert ref_search.json()["total"] == 1
    assert ref_search.json()["results"][0]["match_type"] == "reference"

    kw_search = await client.get("/api/v1/scriptures/search?q=action%20alone")
    assert kw_search.status_code == 200
    assert kw_search.json()["total"] == 1
    assert kw_search.json()["results"][0]["reference"] == "2.47"

    # 5. Rebuild embeddings twice (idempotent) using mock provider
    emb1 = await client.post(
        "/api/v1/admin/embeddings/rebuild",
        headers=admin_headers,
        json={"languages": ["en"]},
    )
    assert emb1.status_code == 202
    assert emb1.json()["embeddings_upserted"] == 1

    emb2 = await client.post(
        "/api/v1/admin/embeddings/rebuild",
        headers=admin_headers,
        json={"languages": ["en"]},
    )
    assert emb2.status_code == 202
    assert emb2.json()["embeddings_upserted"] == 1

    # 6. Audit logs captured admin actions
    async with db_session_factory() as session:
        actions = set((await session.execute(select(AuditLog.action))).scalars().all())
        assert "admin.source_document_created" in actions
        assert "admin.source_document_ingested" in actions
        assert "admin.verse_verification_updated" in actions
        assert "admin.embeddings_rebuilt" in actions
