import hashlib
import hmac
import secrets
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID

import jwt
from pwdlib import PasswordHash

from app.core.config import Settings

password_hasher = PasswordHash.recommended()


def _apply_pepper(plain_password: str, pepper: str = "") -> str:
    cleaned_pepper = (pepper or "").strip()
    if not cleaned_pepper or cleaned_pepper.startswith("change_me"):
        return plain_password
    return hmac.new(
        cleaned_pepper.encode("utf-8"),
        plain_password.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()


def hash_password(plain_password: str, *, pepper: str = "") -> str:
    return password_hasher.hash(_apply_pepper(plain_password, pepper))


def verify_password(plain_password: str, hashed_password: str, *, pepper: str = "") -> bool:
    prepared = _apply_pepper(plain_password, pepper)
    if password_hasher.verify(prepared, hashed_password):
        return True
    # Backward compatibility for accounts created before pepper configuration
    if prepared != plain_password:
        return password_hasher.verify(plain_password, hashed_password)
    return False


def verify_and_update_password(
    plain_password: str, hashed_password: str, *, pepper: str = ""
) -> tuple[bool, str | None]:
    prepared = _apply_pepper(plain_password, pepper)
    verified, updated = password_hasher.verify_and_update(prepared, hashed_password)
    if verified:
        return True, updated
    if prepared != plain_password and password_hasher.verify(plain_password, hashed_password):
        return True, hash_password(plain_password, pepper=pepper)
    return False, None


def generate_refresh_token() -> str:
    return secrets.token_urlsafe(48)


def hash_refresh_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def create_access_token(
    *,
    user_id: UUID,
    username: str,
    role: str,
    settings: Settings,
) -> tuple[str, int]:
    expires_delta = timedelta(minutes=settings.access_token_expire_minutes)
    now = datetime.now(UTC)
    payload: dict[str, Any] = {
        "sub": str(user_id),
        "username": username,
        "role": role,
        "type": "access",
        "iat": int(now.timestamp()),
        "exp": int((now + expires_delta).timestamp()),
    }
    token = jwt.encode(payload, settings.jwt_secret_key, algorithm=settings.jwt_algorithm)
    return token, int(expires_delta.total_seconds())


def decode_access_token(token: str, settings: Settings) -> dict[str, Any]:
    payload = jwt.decode(
        token,
        settings.jwt_secret_key,
        algorithms=[settings.jwt_algorithm],
        options={"require": ["sub", "exp", "type"]},
    )
    if payload.get("type") != "access":
        raise jwt.InvalidTokenError("Invalid token type")
    return payload
