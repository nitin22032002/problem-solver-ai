from uuid import UUID

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import Settings
from app.core.crypto import decrypt_audit_metadata, decrypt_user_text
from app.core.errors import AppError
from app.core.security import hash_password
from app.modules.audit.models import AuditLog
from app.modules.auth.models import RefreshToken, User
from app.modules.conversations.models import Conversation, Message
from app.modules.lessons.models import Bookmark
from app.modules.memories.models import UserMemory
from tests.test_scripture_qa import _seed_two_verified_chapters


async def _register(client: AsyncClient, username: str) -> tuple[dict[str, str], str, str]:
    resp = await client.post(
        "/api/v1/auth/register",
        json={
            "username": username,
            "password": "StrongPassword123!",
            "display_name": username.title(),
        },
    )
    assert resp.status_code == 201
    body = resp.json()
    return (
        {"Authorization": f"Bearer {body['access_token']}"},
        body["refresh_token"],
        body["user"]["id"],
    )


async def test_chat_memory_bookmark_and_audit_encrypted_at_rest(
    client: AsyncClient,
    db_session_factory: async_sessionmaker[AsyncSession],
    test_settings: Settings,
) -> None:
    test_settings.ai_provider = "mock"
    test_settings.encryption_master_key = "unit_test_master_encryption_key_32_bytes!"
    _ch2, v2_47_id, _ch3 = await _seed_two_verified_chapters(client, db_session_factory)

    headers_a, _ref_a, uid_a = await _register(client, "crypto_user_a")
    _headers_b, _ref_b, uid_b = await _register(client, "crypto_user_b")

    secret_chat = "PRIVATE_DILEMMA_9981: Help me with 2.47 at work"
    secret_memory = "PRIVATE_GOAL_4421: Stay calm during tough reviews"
    secret_note = "PRIVATE_BOOKMARK_NOTE_7731: Re-read before exams"

    conv = await client.post(
        "/api/v1/conversations",
        headers=headers_a,
        json={"title": "PRIVATE_TITLE_1122", "language": "en"},
    )
    assert conv.status_code == 201
    conv_id = conv.json()["id"]
    assert conv.json()["title"] == "PRIVATE_TITLE_1122"

    msg_resp = await client.post(
        f"/api/v1/conversations/{conv_id}/messages",
        headers=headers_a,
        json={"content": secret_chat, "stream": False},
    )
    assert msg_resp.status_code == 200
    assert msg_resp.json()["role"] == "assistant"

    mem_resp = await client.post(
        "/api/v1/users/me/memories",
        headers=headers_a,
        json={"memory_type": "goal", "content": secret_memory, "user_approved": True},
    )
    assert mem_resp.status_code == 201
    assert mem_resp.json()["content"] == secret_memory

    bm_resp = await client.post(
        "/api/v1/users/me/bookmarks",
        headers=headers_a,
        json={"verse_id": v2_47_id, "note": secret_note},
    )
    assert bm_resp.status_code == 201
    assert bm_resp.json()["note"] == secret_note

    # Inspect raw database rows: plaintext MUST NOT appear in stored columns
    async with db_session_factory() as session:
        raw_conv = (
            await session.execute(select(Conversation).where(Conversation.id == UUID(conv_id)))
        ).scalar_one()
        assert raw_conv.title.startswith("enc:v1:")
        assert "PRIVATE_TITLE_1122" not in raw_conv.title

        raw_msgs = (
            await session.execute(select(Message).where(Message.conversation_id == UUID(conv_id)))
        ).scalars().all()
        assert len(raw_msgs) == 2
        for raw_m in raw_msgs:
            assert raw_m.content.startswith("enc:v1:")
            assert "PRIVATE_DILEMMA_9981" not in raw_m.content
            if raw_m.structured_payload is not None:
                assert list(raw_m.structured_payload.keys()) == ["_enc"]
                assert raw_m.structured_payload["_enc"].startswith("enc:v1:")

        raw_mem = (
            await session.execute(select(UserMemory).where(UserMemory.user_id == UUID(uid_a)))
        ).scalar_one()
        assert raw_mem.content.startswith("enc:v1:")
        assert "PRIVATE_GOAL_4421" not in raw_mem.content

        raw_bm = (
            await session.execute(select(Bookmark).where(Bookmark.user_id == UUID(uid_a)))
        ).scalar_one()
        assert raw_bm.note is not None and raw_bm.note.startswith("enc:v1:")
        assert "PRIVATE_BOOKMARK_NOTE_7731" not in raw_bm.note

        raw_audit = (
            await session.execute(
                select(AuditLog).where(
                    AuditLog.actor_user_id == UUID(uid_a),
                    AuditLog.action == "memories.created",
                )
            )
        ).scalar_one()
        assert list(raw_audit.metadata_.keys()) == ["_enc"]
        dec_audit = decrypt_audit_metadata(
            raw_audit.metadata_, settings=test_settings, actor_user_id=UUID(uid_a)
        )
        assert dec_audit["memory_type"] == "goal"

        # Cross-user AAD binding: User B's key MUST NOT decrypt User A's ciphertext
        with pytest.raises(AppError) as exc_info:
            decrypt_user_text(
                raw_mem.content,
                settings=test_settings,
                user_id=UUID(uid_b),
                purpose="user_memory",
            )
        assert exc_info.value.code == "decryption_failed"

    # Owner reads decrypted history cleanly via API
    hist = await client.get(f"/api/v1/conversations/{conv_id}/messages", headers=headers_a)
    assert hist.status_code == 200
    assert hist.json()["items"][0]["content"] == secret_chat


async def test_password_pepper_upgrade_change_password_and_security_headers(
    client: AsyncClient,
    db_session_factory: async_sessionmaker[AsyncSession],
    test_settings: Settings,
) -> None:
    headers, old_refresh, uid = await _register(client, "sec_changer")

    # Simulate an older unpeppered Argon2id hash before PASSWORD_PEPPER is enabled
    async with db_session_factory() as session:
        user = (await session.execute(select(User).where(User.id == UUID(uid)))).scalar_one()
        legacy_hash = hash_password("StrongPassword123!")
        user.password_hash = legacy_hash
        await session.commit()

    test_settings.password_pepper = "prod_pepper_secret_v1"

    # Login still succeeds with legacy hash and transparently upgrades to peppered hash
    login_resp = await client.post(
        "/api/v1/auth/login",
        json={"username": "sec_changer", "password": "StrongPassword123!"},
    )
    assert login_resp.status_code == 200
    assert login_resp.headers["X-Content-Type-Options"] == "nosniff"
    assert login_resp.headers["X-Frame-Options"] == "DENY"

    async with db_session_factory() as session:
        upgraded = (await session.execute(select(User).where(User.id == UUID(uid)))).scalar_one()
        assert upgraded.password_hash != legacy_hash

    # Redis rate-limit keys must pseudonymize IP rather than storing raw IP
    app = client._transport.app  # type: ignore[attr-defined]
    assert all("127.0.0.1" not in k for k in app.state.redis.counts)

    # Wrong current password rejected
    bad_cp = await client.post(
        "/api/v1/auth/change-password",
        headers=headers,
        json={"current_password": "WrongPassword!", "new_password": "EvenStrongerPassword456!"},
    )
    assert bad_cp.status_code == 401

    # Valid password change issues fresh tokens and revokes all prior refresh tokens
    cp = await client.post(
        "/api/v1/auth/change-password",
        headers=headers,
        json={
            "current_password": "StrongPassword123!",
            "new_password": "EvenStrongerPassword456!",
        },
    )
    assert cp.status_code == 200
    assert cp.json()["access_token"]

    async with db_session_factory() as session:
        active_tokens = (
            await session.execute(
                select(RefreshToken).where(
                    RefreshToken.user_id == UUID(uid),
                    RefreshToken.revoked_at.is_(None),
                )
            )
        ).scalars().all()
        assert len(active_tokens) == 1

    old_refresh_attempt = await client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": old_refresh},
    )
    assert old_refresh_attempt.status_code == 401

    new_login = await client.post(
        "/api/v1/auth/login",
        json={"username": "sec_changer", "password": "EvenStrongerPassword456!"},
    )
    assert new_login.status_code == 200
