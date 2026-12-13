from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.modules.audit.models import AuditLog


async def _register_and_headers(client: AsyncClient, username: str) -> dict[str, str]:
    resp = await client.post(
        "/api/v1/auth/register",
        json={
            "username": username,
            "password": "StrongPassword123!",
            "display_name": f"User {username}",
        },
    )
    assert resp.status_code == 201
    token = resp.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


async def test_users_me_requires_auth(client: AsyncClient) -> None:
    resp = await client.get("/api/v1/users/me")
    assert resp.status_code == 401
    assert resp.json()["error"]["code"] == "unauthorized"


async def test_profile_and_preferences_crud(client: AsyncClient) -> None:
    headers_a = await _register_and_headers(client, "user_alpha")
    headers_b = await _register_and_headers(client, "user_beta")

    # Read initial profile
    me = await client.get("/api/v1/users/me", headers=headers_a)
    assert me.status_code == 200
    assert me.json()["username"] == "user_alpha"

    # Update profile display_name and email
    patched = await client.patch(
        "/api/v1/users/me",
        headers=headers_a,
        json={"display_name": "Alpha Reflector", "email": "Alpha@Example.com"},
    )
    assert patched.status_code == 200
    assert patched.json()["display_name"] == "Alpha Reflector"
    assert patched.json()["email"] == "alpha@example.com"

    # Second user cannot claim same email (case-insensitive)
    conflict = await client.patch(
        "/api/v1/users/me",
        headers=headers_b,
        json={"email": "alpha@example.com"},
    )
    assert conflict.status_code == 409
    assert conflict.json()["error"]["code"] == "email_taken"

    # Read default preferences
    prefs = await client.get("/api/v1/users/me/preferences", headers=headers_a)
    assert prefs.status_code == 200
    assert prefs.json() == {
        "preferred_language": "en",
        "timezone": "Asia/Kolkata",
        "voice_input_enabled": True,
        "voice_output_enabled": True,
        "memory_enabled": True,
    }

    # Update preferences (including hinglish)
    updated_prefs = await client.patch(
        "/api/v1/users/me/preferences",
        headers=headers_a,
        json={
            "preferred_language": "hinglish",
            "timezone": "America/New_York",
            "voice_output_enabled": False,
            "memory_enabled": False,
        },
    )
    assert updated_prefs.status_code == 200
    assert updated_prefs.json() == {
        "preferred_language": "hinglish",
        "timezone": "America/New_York",
        "voice_input_enabled": True,
        "voice_output_enabled": False,
        "memory_enabled": False,
    }

    # Invalid IANA timezone rejected with 422 validation_error
    invalid_tz = await client.patch(
        "/api/v1/users/me/preferences",
        headers=headers_a,
        json={"timezone": "Mars/Olympus"},
    )
    assert invalid_tz.status_code == 422
    assert invalid_tz.json()["error"]["code"] == "validation_error"


async def test_audit_events_recorded_on_register_and_preferences_update(
    client: AsyncClient,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    headers = await _register_and_headers(client, "audit_seeker")
    resp = await client.patch(
        "/api/v1/users/me/preferences",
        headers=headers,
        json={"memory_enabled": False},
    )
    assert resp.status_code == 200

    async with db_session_factory() as session:
        rows = (await session.execute(select(AuditLog.action))).scalars().all()
        assert "auth.register" in rows
        assert "users.preferences_updated" in rows
