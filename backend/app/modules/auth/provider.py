from abc import ABC, abstractmethod

from fastapi import status
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.errors import AppError
from app.core.security import verify_and_update_password
from app.modules.auth.models import User


class AuthProvider(ABC):
    """Extensible authentication provider interface."""

    @property
    @abstractmethod
    def provider_name(self) -> str:
        """Identifier stored in users.auth_provider."""

    @abstractmethod
    async def authenticate(
        self,
        db: AsyncSession,
        *,
        username: str,
        password: str,
    ) -> User:
        """Verify credentials and return the active User or raise AppError."""


class LocalPasswordAuthProvider(AuthProvider):
    """Default username + password provider using Argon2 verification."""

    def __init__(self, *, pepper: str = "") -> None:
        self._pepper = pepper

    @property
    def provider_name(self) -> str:
        return "local_password"

    async def authenticate(
        self,
        db: AsyncSession,
        *,
        username: str,
        password: str,
    ) -> User:
        normalized = username.strip().lower()
        result = await db.execute(
            select(User).where(
                or_(
                    func.lower(User.username) == normalized,
                    func.lower(User.email) == normalized,
                )
            )
        )
        user = result.scalar_one_or_none()
        if user is None or user.auth_provider != self.provider_name or not user.password_hash:
            raise AppError(
                code="invalid_credentials",
                message="Invalid username or password.",
                status_code=status.HTTP_401_UNAUTHORIZED,
            )
        verified, updated_hash = verify_and_update_password(
            password, user.password_hash, pepper=self._pepper
        )
        if not verified:
            raise AppError(
                code="invalid_credentials",
                message="Invalid username or password.",
                status_code=status.HTTP_401_UNAUTHORIZED,
            )
        if user.status != "active":
            raise AppError(
                code="account_disabled",
                message="This user account is disabled.",
                status_code=status.HTTP_403_FORBIDDEN,
            )
        if updated_hash is not None:
            user.password_hash = updated_hash
        return user


def get_auth_provider(settings: Settings) -> AuthProvider:
    if settings.auth_provider == "local_password":
        return LocalPasswordAuthProvider(pepper=settings.password_pepper)
    raise AppError(
        code="unsupported_auth_provider",
        message=f"Unsupported auth provider: {settings.auth_provider}",
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
    )
