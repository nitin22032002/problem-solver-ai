from collections.abc import AsyncGenerator
from pathlib import Path

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import Settings, get_settings
from app.core.database import Base, get_db
from app.core.rate_limit import rate_limiter
from app.main import create_app


class FakeRedis:
    """Minimal async Redis stub for Phase 1 health and rate-limit tests."""

    def __init__(self, *, healthy: bool = True) -> None:
        self.healthy = healthy
        self.counts: dict[str, int] = {}

    async def ping(self) -> bool:
        if not self.healthy:
            raise ConnectionError("Redis unavailable")
        return True

    async def incr(self, key: str) -> int:
        self.counts[key] = self.counts.get(key, 0) + 1
        return self.counts[key]

    async def expire(self, key: str, seconds: int) -> bool:
        return True

    async def aclose(self) -> None:
        return None


@pytest.fixture
def test_settings() -> Settings:
    return Settings(
        app_env="test",
        database_url="sqlite+aiosqlite:///:memory:",
        jwt_secret_key="test_secret_key_for_unit_and_integration_tests_32b",
        rate_limit_auth_per_minute=20,
        rate_limit_voice_per_minute=10,
        retrieval_min_score=0.02,
        ai_provider="mock",
        stt_provider="mock",
        tts_provider="mock",
    )


@pytest.fixture
async def db_session_factory(
    tmp_path: Path,
) -> AsyncGenerator[async_sessionmaker[AsyncSession], None]:
    db_path = tmp_path / "test_phase1.db"
    engine = create_async_engine(f"sqlite+aiosqlite:///{db_path}")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    factory = async_sessionmaker(engine, expire_on_commit=False, class_=AsyncSession)
    try:
        yield factory
    finally:
        await engine.dispose()


@pytest.fixture
async def client(
    test_settings: Settings,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> AsyncGenerator[AsyncClient, None]:
    rate_limiter.reset_memory()
    app = create_app(settings_override=test_settings, init_redis=False)
    app.state.redis = FakeRedis(healthy=True)

    async def override_get_db() -> AsyncGenerator[AsyncSession, None]:
        async with db_session_factory() as session:
            yield session

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_settings] = lambda: test_settings

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as async_client:
        yield async_client
