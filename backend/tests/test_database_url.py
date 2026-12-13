from app.core.database import build_engine, prepare_async_database_url


def test_prepare_async_database_url_normalizes_neon_pooled_url() -> None:
    raw = (
        "postgresql://user:pass@ep-cool-host-pooler.ap-southeast-1.aws.neon.tech"
        "/neondb?sslmode=require&channel_binding=require"
    )
    normalized, connect_args = prepare_async_database_url(raw)
    assert normalized == (
        "postgresql+asyncpg://user:pass@ep-cool-host-pooler.ap-southeast-1.aws.neon.tech/neondb"
    )
    assert connect_args == {"ssl": "require"}


def test_prepare_async_database_url_handles_postgres_scheme_and_extra_params() -> None:
    raw = "postgres://user:pass@localhost:5432/appdb?application_name=sps&sslmode=disable"
    normalized, connect_args = prepare_async_database_url(raw)
    assert normalized == "postgresql+asyncpg://user:pass@localhost:5432/appdb?application_name=sps"
    assert connect_args == {"ssl": False}


def test_prepare_async_database_url_keeps_sqlite_untouched() -> None:
    raw = "sqlite+aiosqlite:///:memory:"
    normalized, connect_args = prepare_async_database_url(raw)
    assert normalized == raw
    assert connect_args == {}


def test_build_engine_accepts_neon_url_shape() -> None:
    engine = build_engine(
        "postgresql://user:pass@ep-cool-host-pooler.ap-southeast-1.aws.neon.tech"
        "/neondb?sslmode=require&channel_binding=require"
    )
    assert engine.url.drivername == "postgresql+asyncpg"
    assert "sslmode" not in engine.url.query
    assert "channel_binding" not in engine.url.query
