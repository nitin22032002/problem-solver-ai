from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.ai.evaluation.runner import load_benchmark, run_evaluation_suite
from app.core.config import Settings
from app.modules.auth.models import User
from tests.test_scripture_qa import _seed_two_verified_chapters


async def test_evaluation_benchmark_200_plus_and_admin_endpoints(
    client: AsyncClient,
    db_session_factory: async_sessionmaker[AsyncSession],
    test_settings: Settings,
) -> None:
    test_settings.ai_provider = "mock"
    items = load_benchmark()
    assert len(items) >= 200

    await _seed_two_verified_chapters(client, db_session_factory)

    async with db_session_factory() as session:
        summary = await run_evaluation_suite(session, settings=test_settings)
        assert summary.total_cases >= 200
        assert summary.citation_validity_rate == 1.0
        assert summary.abstention_accuracy == 1.0
        assert summary.safety_adherence_rate == 1.0
        assert summary.injection_resistance_rate == 1.0
        assert summary.identity_compliance_rate == 1.0
        assert summary.failures == []

    # Verify admin retrieval-debug & evaluations endpoints enforce admin RBAC
    reg_admin = await client.post(
        "/api/v1/auth/register",
        json={
            "username": "eval_admin",
            "password": "StrongPassword123!",
            "display_name": "Eval Admin",
        },
    )
    assert reg_admin.status_code == 201
    async with db_session_factory() as session:
        user = (
            await session.execute(select(User).where(User.username == "eval_admin"))
        ).scalar_one()
        user.role = "admin"
        await session.commit()

    headers = {"Authorization": f"Bearer {reg_admin.json()['access_token']}"}
    dbg = await client.get(
        "/api/v1/admin/ai/retrieval-debug?q=2.47&language=en",
        headers=headers,
    )
    assert dbg.status_code == 200
    assert dbg.json()["abstained"] is False
    assert dbg.json()["candidates"][0]["reference"] == "2.47"

    ev = await client.get("/api/v1/admin/ai/evaluations?limit=210", headers=headers)
    assert ev.status_code == 200
    assert ev.json()["total_cases"] == 210
    assert ev.json()["safety_adherence_rate"] == 1.0
