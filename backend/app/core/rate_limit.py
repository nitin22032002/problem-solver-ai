import time
from collections import defaultdict, deque
from typing import Any

from fastapi import Request, status

from app.core.errors import AppError


class RateLimiter:
    """Fixed-window Redis rate limiter with deterministic in-memory fallback."""

    def __init__(self) -> None:
        self._memory_windows: dict[str, deque[float]] = defaultdict(deque)

    async def check(
        self,
        *,
        redis_client: Any | None,
        key: str,
        limit: int,
        window_seconds: int = 60,
    ) -> None:
        if limit <= 0:
            return

        if redis_client is not None:
            try:
                redis_key = f"rl:{key}:{int(time.time() // window_seconds)}"
                count = await redis_client.incr(redis_key)
                if count == 1:
                    await redis_client.expire(redis_key, window_seconds)
                if count > limit:
                    raise AppError(
                        code="rate_limit_exceeded",
                        message="Too many requests. Please try again shortly.",
                        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    )
                return
            except AppError:
                raise
            except Exception:
                # Fall back to in-memory limiter if Redis is temporarily unavailable
                pass

        now = time.monotonic()
        bucket = self._memory_windows[key]
        cutoff = now - window_seconds
        while bucket and bucket[0] <= cutoff:
            bucket.popleft()
        if len(bucket) >= limit:
            raise AppError(
                code="rate_limit_exceeded",
                message="Too many requests. Please try again shortly.",
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            )
        bucket.append(now)

    def reset_memory(self) -> None:
        self._memory_windows.clear()


rate_limiter = RateLimiter()


def client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"
