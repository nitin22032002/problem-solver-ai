from httpx import AsyncClient

from app.core.config import Settings


async def test_register_login_refresh_and_logout_flow(client: AsyncClient) -> None:
    # Register
    reg = await client.post(
        "/api/v1/auth/register",
        json={
            "username": "Arjuna_01",
            "password": "StrongPassword123!",
            "display_name": "Arjuna Pandava",
            "preferred_language": "hi",
            "timezone": "Asia/Kolkata",
        },
    )
    assert reg.status_code == 201
    reg_body = reg.json()
    assert reg_body["token_type"] == "bearer"
    assert reg_body["user"]["username"] == "Arjuna_01"
    assert reg_body["user"]["email"] is None
    assert reg_body["user"]["role"] == "user"

    # Duplicate username (case-insensitive) -> 409
    dup = await client.post(
        "/api/v1/auth/register",
        json={
            "username": "arjuna_01",
            "password": "StrongPassword123!",
            "display_name": "Duplicate",
        },
    )
    assert dup.status_code == 409
    assert dup.json()["error"]["code"] == "username_taken"

    # Login (case-insensitive username)
    login = await client.post(
        "/api/v1/auth/login",
        json={"username": "arjuna_01", "password": "StrongPassword123!"},
    )
    assert login.status_code == 200
    login_body = login.json()
    first_refresh = login_body["refresh_token"]

    # Refresh rotation succeeds
    refreshed = await client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": first_refresh},
    )
    assert refreshed.status_code == 200
    second_refresh = refreshed.json()["refresh_token"]
    assert second_refresh != first_refresh

    # Reusing rotated token fails and revokes session tokens
    reused = await client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": first_refresh},
    )
    assert reused.status_code == 401
    assert reused.json()["error"]["code"] == "refresh_token_revoked"

    # Second refresh token should now also be revoked due to reuse detection
    blocked = await client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": second_refresh},
    )
    assert blocked.status_code == 401

    # Fresh login then explicit logout revokes token
    login2 = await client.post(
        "/api/v1/auth/login",
        json={"username": "Arjuna_01", "password": "StrongPassword123!"},
    )
    assert login2.status_code == 200
    access2 = login2.json()["access_token"]
    refresh2 = login2.json()["refresh_token"]

    logout = await client.post(
        "/api/v1/auth/logout",
        headers={"Authorization": f"Bearer {access2}"},
        json={"refresh_token": refresh2},
    )
    assert logout.status_code == 204

    after_logout = await client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": refresh2},
    )
    assert after_logout.status_code == 401


async def test_login_invalid_password_returns_401(client: AsyncClient) -> None:
    await client.post(
        "/api/v1/auth/register",
        json={
            "username": "seeker",
            "password": "ValidPassword123",
            "display_name": "Seeker",
        },
    )
    bad = await client.post(
        "/api/v1/auth/login",
        json={"username": "seeker", "password": "WrongPassword999"},
    )
    assert bad.status_code == 401
    assert bad.json()["error"]["code"] == "invalid_credentials"


async def test_auth_rate_limit_enforced(
    client: AsyncClient,
    test_settings: Settings,
) -> None:
    test_settings.rate_limit_auth_per_minute = 3
    for _ in range(3):
        resp = await client.post(
            "/api/v1/auth/login",
            json={"username": "nobody", "password": "badpassword"},
        )
        assert resp.status_code == 401

    limited = await client.post(
        "/api/v1/auth/login",
        json={"username": "nobody", "password": "badpassword"},
    )
    assert limited.status_code == 429
    assert limited.json()["error"]["code"] == "rate_limit_exceeded"


async def test_login_accepts_registered_email_or_username(client: AsyncClient) -> None:
    reg = await client.post(
        "/api/v1/auth/register",
        json={
            "username": "ng_12",
            "password": "StrongPassword123!",
            "display_name": "NG Seeker",
            "email": "Ng.Seeker@Example.com",
            "preferred_language": "hinglish",
        },
    )
    assert reg.status_code == 201

    login_by_email = await client.post(
        "/api/v1/auth/login",
        json={"username": "ng.seeker@example.com", "password": "StrongPassword123!"},
    )
    assert login_by_email.status_code == 200
    assert login_by_email.json()["user"]["username"] == "ng_12"
