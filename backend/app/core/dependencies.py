from typing import Annotated, Any
from uuid import UUID

import jwt
from fastapi import Depends, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.crypto import pseudonymize_tracking_value
from app.core.database import get_db
from app.core.errors import AppError
from app.core.rate_limit import client_ip, rate_limiter
from app.core.security import decode_access_token
from app.modules.auth.models import User

bearer_scheme = HTTPBearer(auto_error=False)


def get_redis_from_request(request: Request) -> Any | None:
    return getattr(request.app.state, "redis", None)


async def enforce_auth_rate_limit(
    request: Request,
    settings: Annotated[Settings, Depends(get_settings)],
) -> None:
    redis_client = get_redis_from_request(request)
    ip_hash = pseudonymize_tracking_value(
        client_ip(request), settings=settings, namespace="rate_limit_auth"
    )
    await rate_limiter.check(
        redis_client=redis_client,
        key=f"auth:{ip_hash}",
        limit=settings.rate_limit_auth_per_minute,
        window_seconds=60,
    )


async def enforce_chat_rate_limit(
    request: Request,
    settings: Annotated[Settings, Depends(get_settings)],
) -> None:
    redis_client = get_redis_from_request(request)
    ip_hash = pseudonymize_tracking_value(
        client_ip(request), settings=settings, namespace="rate_limit_chat"
    )
    await rate_limiter.check(
        redis_client=redis_client,
        key=f"chat:{ip_hash}",
        limit=settings.rate_limit_chat_per_minute,
        window_seconds=60,
    )


async def enforce_voice_rate_limit(
    request: Request,
    settings: Annotated[Settings, Depends(get_settings)],
) -> None:
    redis_client = get_redis_from_request(request)
    ip_hash = pseudonymize_tracking_value(
        client_ip(request), settings=settings, namespace="rate_limit_voice"
    )
    await rate_limiter.check(
        redis_client=redis_client,
        key=f"voice:{ip_hash}",
        limit=settings.rate_limit_voice_per_minute,
        window_seconds=60,
    )


async def enforce_feedback_rate_limit(
    request: Request,
    settings: Annotated[Settings, Depends(get_settings)],
) -> None:
    redis_client = get_redis_from_request(request)
    ip_hash = pseudonymize_tracking_value(
        client_ip(request), settings=settings, namespace="rate_limit_feedback"
    )
    await rate_limiter.check(
        redis_client=redis_client,
        key=f"feedback:{ip_hash}",
        limit=10,
        window_seconds=60,
    )


async def get_current_user(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer_scheme)],
    db: Annotated[AsyncSession, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> User:
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise AppError(
            code="unauthorized",
            message="Authentication credentials were not provided.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )

    try:
        payload = decode_access_token(credentials.credentials, settings)
        user_id = UUID(str(payload["sub"]))
    except (jwt.PyJWTError, ValueError) as exc:
        raise AppError(
            code="invalid_token",
            message="Invalid or expired access token.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        ) from exc

    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()
    if user is None:
        raise AppError(
            code="invalid_token",
            message="User account not found.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )
    if user.status != "active":
        raise AppError(
            code="account_disabled",
            message="This user account is disabled.",
            status_code=status.HTTP_403_FORBIDDEN,
        )
    return user


async def get_optional_current_user(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer_scheme)],
    db: Annotated[AsyncSession, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> User | None:
    if credentials is None or credentials.scheme.lower() != "bearer":
        return None
    try:
        payload = decode_access_token(credentials.credentials, settings)
        user_id = UUID(str(payload["sub"]))
    except (jwt.PyJWTError, ValueError):
        return None
    user = (await db.execute(select(User).where(User.id == user_id))).scalar_one_or_none()
    if user is None or user.status != "active":
        return None
    return user


async def require_admin(
    current_user: Annotated[User, Depends(get_current_user)],
) -> User:
    if current_user.role != "admin":
        raise AppError(
            code="forbidden",
            message="Administrator access is required.",
            status_code=status.HTTP_403_FORBIDDEN,
        )
    return current_user
