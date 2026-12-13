from datetime import UTC, datetime, timedelta
from uuid import UUID

from fastapi import status
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.errors import AppError
from app.core.security import (
    create_access_token,
    generate_refresh_token,
    hash_password,
    hash_refresh_token,
    verify_password,
)
from app.modules.audit.service import record_audit_event
from app.modules.auth.models import RefreshToken, User
from app.modules.auth.provider import get_auth_provider
from app.modules.auth.schemas import (
    AuthTokenResponse,
    ChangePasswordRequest,
    LoginRequest,
    RegisterRequest,
)
from app.modules.users.models import UserPreferences
from app.modules.users.schemas import UserProfile


def _as_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=UTC)


async def _issue_session_tokens(
    db: AsyncSession,
    *,
    user: User,
    settings: Settings,
) -> AuthTokenResponse:
    access_token, expires_in = create_access_token(
        user_id=user.id,
        username=user.username,
        role=user.role,
        settings=settings,
    )
    raw_refresh = generate_refresh_token()
    refresh_record = RefreshToken(
        user_id=user.id,
        token_hash=hash_refresh_token(raw_refresh),
        expires_at=datetime.now(UTC) + timedelta(days=settings.refresh_token_expire_days),
    )
    db.add(refresh_record)
    return AuthTokenResponse(
        access_token=access_token,
        refresh_token=raw_refresh,
        expires_in=expires_in,
        user=UserProfile.model_validate(user),
    )


async def register_user(
    db: AsyncSession,
    *,
    payload: RegisterRequest,
    settings: Settings,
) -> AuthTokenResponse:
    provider = get_auth_provider(settings)
    normalized_username = payload.username.strip().lower()
    normalized_email = str(payload.email).strip().lower() if payload.email else None

    existing = await db.execute(
        select(User.id).where(func.lower(User.username) == normalized_username)
    )
    if existing.scalar_one_or_none() is not None:
        raise AppError(
            code="username_taken",
            message="That username is already registered.",
            status_code=status.HTTP_409_CONFLICT,
        )

    if normalized_email is not None:
        existing_email = await db.execute(
            select(User.id).where(func.lower(User.email) == normalized_email)
        )
        if existing_email.scalar_one_or_none() is not None:
            raise AppError(
                code="email_taken",
                message="That email address is already registered.",
                status_code=status.HTTP_409_CONFLICT,
            )

    user = User(
        username=payload.username.strip(),
        email=normalized_email,
        password_hash=hash_password(payload.password, pepper=settings.password_pepper),
        auth_provider=provider.provider_name,
        display_name=payload.display_name.strip(),
        role="user",
        status="active",
    )
    db.add(user)
    await db.flush()

    prefs = UserPreferences(
        user_id=user.id,
        preferred_language=payload.preferred_language,
        timezone=payload.timezone,
    )
    db.add(prefs)

    tokens = await _issue_session_tokens(db, user=user, settings=settings)
    await record_audit_event(
        db,
        actor_user_id=user.id,
        action="auth.register",
        target_type="user",
        target_id=str(user.id),
        metadata={"auth_provider": provider.provider_name},
    )

    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise AppError(
            code="account_conflict",
            message="Username or email already exists.",
            status_code=status.HTTP_409_CONFLICT,
        ) from exc

    await db.refresh(user)
    tokens.user = UserProfile.model_validate(user)
    return tokens


async def login_user(
    db: AsyncSession,
    *,
    payload: LoginRequest,
    settings: Settings,
) -> AuthTokenResponse:
    provider = get_auth_provider(settings)
    user = await provider.authenticate(
        db,
        username=payload.username,
        password=payload.password,
    )
    tokens = await _issue_session_tokens(db, user=user, settings=settings)
    await record_audit_event(
        db,
        actor_user_id=user.id,
        action="auth.login",
        target_type="user",
        target_id=str(user.id),
    )
    await db.commit()
    return tokens


async def refresh_session(
    db: AsyncSession,
    *,
    raw_refresh_token: str,
    settings: Settings,
) -> AuthTokenResponse:
    token_hash = hash_refresh_token(raw_refresh_token)
    result = await db.execute(select(RefreshToken).where(RefreshToken.token_hash == token_hash))
    stored = result.scalar_one_or_none()

    if stored is None:
        raise AppError(
            code="invalid_refresh_token",
            message="Refresh token is invalid.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )

    now = datetime.now(UTC)
    if stored.revoked_at is not None:
        # Refresh token reuse detected: revoke all active tokens for this user
        await db.execute(
            update(RefreshToken)
            .where(RefreshToken.user_id == stored.user_id, RefreshToken.revoked_at.is_(None))
            .values(revoked_at=now)
        )
        await record_audit_event(
            db,
            actor_user_id=stored.user_id,
            action="auth.refresh_reuse_detected",
            target_type="user",
            target_id=str(stored.user_id),
        )
        await db.commit()
        raise AppError(
            code="refresh_token_revoked",
            message="Refresh token has already been used or revoked.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )

    if _as_utc(stored.expires_at) <= now:
        stored.revoked_at = now
        await db.commit()
        raise AppError(
            code="refresh_token_expired",
            message="Refresh token has expired.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )

    user_result = await db.execute(select(User).where(User.id == stored.user_id))
    user = user_result.scalar_one_or_none()
    if user is None or user.status != "active":
        raise AppError(
            code="account_unavailable",
            message="User account is inactive or missing.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )

    stored.revoked_at = now
    tokens = await _issue_session_tokens(db, user=user, settings=settings)
    await db.commit()
    return tokens


async def logout_user(
    db: AsyncSession,
    *,
    user_id: UUID,
    raw_refresh_token: str,
) -> None:
    token_hash = hash_refresh_token(raw_refresh_token)
    result = await db.execute(
        select(RefreshToken).where(
            RefreshToken.token_hash == token_hash,
            RefreshToken.user_id == user_id,
        )
    )
    stored = result.scalar_one_or_none()
    if stored is not None and stored.revoked_at is None:
        stored.revoked_at = datetime.now(UTC)
        await record_audit_event(
            db,
            actor_user_id=user_id,
            action="auth.logout",
            target_type="user",
            target_id=str(user_id),
        )
        await db.commit()


async def change_password(
    db: AsyncSession,
    *,
    user: User,
    payload: ChangePasswordRequest,
    settings: Settings,
) -> AuthTokenResponse:
    if not user.password_hash or not verify_password(
        payload.current_password,
        user.password_hash,
        pepper=settings.password_pepper,
    ):
        raise AppError(
            code="invalid_current_password",
            message="Current password is incorrect.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )

    if payload.current_password == payload.new_password:
        raise AppError(
            code="password_reuse_forbidden",
            message="New password must be different from your current password.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        )

    now = datetime.now(UTC)
    user.password_hash = hash_password(payload.new_password, pepper=settings.password_pepper)
    await db.execute(
        update(RefreshToken)
        .where(RefreshToken.user_id == user.id, RefreshToken.revoked_at.is_(None))
        .values(revoked_at=now)
    )
    tokens = await _issue_session_tokens(db, user=user, settings=settings)
    await record_audit_event(
        db,
        actor_user_id=user.id,
        action="auth.password_changed",
        target_type="user",
        target_id=str(user.id),
        metadata={"sessions_revoked": True},
        settings=settings,
    )
    await db.commit()
    await db.refresh(user)
    tokens.user = UserProfile.model_validate(user)
    return tokens
