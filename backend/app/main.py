import logging
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from uuid import uuid4

from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import RedirectResponse

from app.core.config import Settings, get_settings
from app.core.errors import (
    AppError,
    OperationalError,
    SQLAlchemyError,
    app_error_handler,
    database_unavailable_handler,
    http_exception_handler,
    validation_error_handler,
)
from app.core.logging import configure_logging, request_id_ctx
from app.core.redis import create_redis_client
from app.modules.admin.router import router as admin_router
from app.modules.auth.router import router as auth_router
from app.modules.conversations.router import router as conversations_router
from app.modules.feedback.router import router as feedback_router
from app.modules.health.router import router as health_router
from app.modules.lessons.router import router as lessons_router
from app.modules.memories.router import router as memories_router
from app.modules.scriptures.router import router as scriptures_router
from app.modules.users.router import router as users_router
from app.modules.voice.router import router as voice_router

logger = logging.getLogger(__name__)


def create_app(
    settings_override: Settings | None = None,
    *,
    init_redis: bool = True,
) -> FastAPI:
    settings = settings_override or get_settings()
    configure_logging(settings.log_level)

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        if init_redis and getattr(app.state, "redis", None) is None:
            app.state.redis = create_redis_client(settings.redis_url)
        try:
            yield
        finally:
            redis_client = getattr(app.state, "redis", None)
            if redis_client is not None and hasattr(redis_client, "aclose"):
                await redis_client.aclose()

    app = FastAPI(
        title=settings.app_name,
        version=settings.app_version,
        docs_url=f"{settings.api_v1_prefix}/docs" if settings.enable_docs else None,
        redoc_url=f"{settings.api_v1_prefix}/redoc" if settings.enable_docs else None,
        openapi_url=f"{settings.api_v1_prefix}/openapi.json" if settings.enable_docs else None,
        swagger_ui_parameters={"persistAuthorization": True},
        lifespan=lifespan,
    )

    if settings.enable_docs:

        @app.get("/docs", include_in_schema=False)
        async def root_swagger_redirect() -> RedirectResponse:
            return RedirectResponse(url=f"{settings.api_v1_prefix}/docs")

        @app.get("/redoc", include_in_schema=False)
        async def root_redoc_redirect() -> RedirectResponse:
            return RedirectResponse(url=f"{settings.api_v1_prefix}/redoc")

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.middleware("http")
    async def request_id_middleware(
        request: Request,
        call_next: Callable[[Request], Awaitable[Response]],
    ) -> Response:
        req_id = request.headers.get("X-Request-ID") or str(uuid4())
        token = request_id_ctx.set(req_id)
        try:
            response = await call_next(request)
            response.headers["X-Request-ID"] = req_id
            response.headers.setdefault("X-Content-Type-Options", "nosniff")
            response.headers.setdefault("X-Frame-Options", "DENY")
            response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
            response.headers.setdefault(
                "Permissions-Policy", "camera=(), microphone=(self), geolocation=()"
            )
            return response
        finally:
            request_id_ctx.reset(token)

    app.add_exception_handler(AppError, app_error_handler)
    app.add_exception_handler(HTTPException, http_exception_handler)
    app.add_exception_handler(RequestValidationError, validation_error_handler)
    app.add_exception_handler(OperationalError, database_unavailable_handler)
    app.add_exception_handler(SQLAlchemyError, database_unavailable_handler)
    app.add_exception_handler(OSError, database_unavailable_handler)

    app.include_router(health_router, prefix=settings.api_v1_prefix)
    app.include_router(auth_router, prefix=settings.api_v1_prefix)
    app.include_router(users_router, prefix=settings.api_v1_prefix)
    app.include_router(scriptures_router, prefix=settings.api_v1_prefix)
    app.include_router(conversations_router, prefix=settings.api_v1_prefix)
    app.include_router(lessons_router, prefix=settings.api_v1_prefix)
    app.include_router(memories_router, prefix=settings.api_v1_prefix)
    app.include_router(feedback_router, prefix=settings.api_v1_prefix)
    app.include_router(voice_router, prefix=settings.api_v1_prefix)
    app.include_router(admin_router, prefix=settings.api_v1_prefix)

    return app


app = create_app()
