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


async def test_swagger_and_openapi_enabled(client: AsyncClient) -> None:
    root_docs = await client.get("/docs", follow_redirects=False)
    assert root_docs.status_code == 307
    assert root_docs.headers["location"] == "/api/v1/docs"

    swagger_page = await client.get("/api/v1/docs")
    assert swagger_page.status_code == 200
    assert "Swagger UI" in swagger_page.text

    schema = await client.get("/api/v1/openapi.json")
    assert schema.status_code == 200
    assert "/api/v1/conversations" in schema.json()["paths"]
    assert "/api/v1/lessons/today" in schema.json()["paths"]
