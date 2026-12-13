from collections.abc import AsyncGenerator
from typing import Any
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.orm import DeclarativeBase

from app.core.config import get_settings


class Base(DeclarativeBase):
    """Shared SQLAlchemy declarative base."""


def prepare_async_database_url(raw_url: str) -> tuple[str, dict[str, Any]]:
    """Normalize Postgres/Neon URLs for SQLAlchemy asyncpg without mutating .env values."""
    parts = urlsplit(raw_url)
    scheme = parts.scheme

    if scheme in ("postgres", "postgresql"):
        scheme = "postgresql+asyncpg"

    if scheme != "postgresql+asyncpg":
        return raw_url, {}

    connect_args: dict[str, Any] = {}
    filtered_query: list[tuple[str, str]] = []
    for key, value in parse_qsl(parts.query, keep_blank_values=True):
        lowered = key.lower()
        if lowered == "sslmode":
            if value == "disable":
                connect_args["ssl"] = False
            elif value in ("allow", "prefer", "require", "verify-ca", "verify-full"):
                connect_args["ssl"] = value
            continue
        if lowered == "channel_binding":
            # asyncpg rejects libpq's channel_binding parameter in connect() kwargs
            continue
        filtered_query.append((key, value))

    normalized = urlunsplit(
        (scheme, parts.netloc, parts.path, urlencode(filtered_query), parts.fragment)
    )
    return normalized, connect_args


def build_engine(database_url: str | None = None) -> AsyncEngine:
    raw_url = database_url or get_settings().database_url
    url, connect_args = prepare_async_database_url(raw_url)
    kwargs: dict[str, Any] = {"pool_pre_ping": True}
    if url.startswith("sqlite"):
        kwargs.pop("pool_pre_ping", None)
    else:
        kwargs["pool_recycle"] = 300
        if connect_args:
            kwargs["connect_args"] = connect_args
    return create_async_engine(url, **kwargs)


engine = build_engine()
async_session_factory = async_sessionmaker(engine, expire_on_commit=False, class_=AsyncSession)


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    async with async_session_factory() as session:
        yield session
