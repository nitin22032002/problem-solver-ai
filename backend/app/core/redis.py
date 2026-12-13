import logging
from typing import Any

from redis.asyncio import Redis

from app.core.config import get_settings

logger = logging.getLogger(__name__)


def create_redis_client(redis_url: str | None = None) -> Redis[str]:
    url = redis_url or get_settings().redis_url
    return Redis.from_url(
        url,
        decode_responses=True,
        socket_connect_timeout=1.5,
        socket_timeout=1.5,
    )


async def check_redis_health(client: Any | None) -> str:
    if client is None:
        return "down"
    try:
        pong = await client.ping()
        return "ok" if pong else "down"
    except Exception as exc:
        logger.warning("Redis health check failed: %s", exc)
        return "down"
