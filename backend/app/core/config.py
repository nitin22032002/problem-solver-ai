from functools import lru_cache
from typing import Literal

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application settings loaded from environment variables."""

    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "System Problem Solver by Krishna"
    app_env: Literal["local", "test", "staging", "production"] = "local"
    app_debug: bool = False
    log_level: str = "INFO"
    api_v1_prefix: str = "/api/v1"
    app_version: str = "0.1.0"
    enable_docs: bool = True

    # CORS
    backend_cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"

    # Database & Redis
    database_url: str = (
        "postgresql+asyncpg://postgres:change_me_local_postgres_password@localhost:5432/krishna_problem_solver"
    )
    database_url_unpooled: str | None = None
    redis_url: str = "redis://localhost:6380/0"

    # Auth
    auth_provider: Literal["local_password"] = "local_password"
    jwt_secret_key: str = Field(default="dev_only_insecure_secret_change_in_production_32bytes")
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 15
    refresh_token_expire_days: int = 30
    encryption_master_key: str = ""
    password_pepper: str = ""

    # AI & Voice (configurable for Phase 3/5; kept here for uniform config surface)
    ai_provider: str = "gemini"
    embedding_provider: str = "gemini"
    gemini_api_key: str = ""
    gemini_llm_model: str = "gemini-2.5-flash"
    gemini_embedding_model: str = "text-embedding-004"
    embedding_dimensions: int = 768
    ai_max_output_tokens: int = 1200
    ai_temperature: float = 0.3
    retrieval_candidate_count: int = 20
    retrieval_top_k: int = 4
    retrieval_min_score: float = 0.02
    conversation_context_window: int = 10
    memory_require_user_approval: bool = True
    memory_prompt_limit: int = 5
    prompt_version: str = "v1.0.0"
    reranker_provider: str = "none"
    stt_provider: str = "mock"
    tts_provider: str = "mock"
    stt_api_key: str = ""
    tts_api_key: str = ""
    voice_max_upload_mb: int = 10
    voice_retention_seconds: int = 0

    # Object Storage (S3 / RustFS)
    s3_endpoint_url: str = "http://localhost:9000"
    s3_access_key_id: str = "change_me_s3_access_key"
    s3_secret_access_key: str = "change_me_s3_secret_key"
    s3_bucket_name: str = "problem-solver-assets"
    s3_region: str = "us-east-1"

    # Personalization defaults
    default_timezone: str = "Asia/Kolkata"
    default_language: Literal["en", "hi", "sa", "hinglish"] = "en"

    # Rate limits (requests per minute)
    rate_limit_auth_per_minute: int = 10
    rate_limit_chat_per_minute: int = 20
    rate_limit_voice_per_minute: int = 10

    @property
    def cors_origins_list(self) -> list[str]:
        return [origin.strip() for origin in self.backend_cors_origins.split(",") if origin.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
