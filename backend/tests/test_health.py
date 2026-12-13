from httpx import AsyncClient

from tests.conftest import FakeRedis


async def test_health_ok(client: AsyncClient) -> None:
    response = await client.get("/api/v1/health", headers={"X-Request-ID": "req-health-1"})
    assert response.status_code == 200
    assert response.headers["X-Request-ID"] == "req-health-1"
    body = response.json()
    assert body["status"] == "ok"
    assert body["database"] == "ok"
    assert body["redis"] == "ok"


async def test_health_degraded_when_redis_down(client: AsyncClient) -> None:
    # Access app via transport to simulate Redis outage
    app = client._transport.app  # type: ignore[attr-defined]
    app.state.redis = FakeRedis(healthy=False)

    response = await client.get("/api/v1/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "degraded"
    assert body["database"] == "ok"
    assert body["redis"] == "down"
