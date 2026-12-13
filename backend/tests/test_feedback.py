from uuid import UUID

from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.modules.auth.models import User
from app.modules.feedback.models import UserFeedback


async def _register_user(
    client: AsyncClient,
    db_session_factory: async_sessionmaker[AsyncSession],
    *,
    username: str,
    make_admin: bool = False,
) -> dict[str, str]:
    resp = await client.post(
        "/api/v1/auth/register",
        json={
            "username": username,
            "password": "StrongPassword123!",
            "display_name": f"{username.title()} Seeker",
        },
    )
    assert resp.status_code == 201
    if make_admin:
        async with db_session_factory() as session:
            user = (
                await session.execute(select(User).where(User.username == username))
            ).scalar_one()
            user.role = "admin"
            await session.commit()
    token = resp.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


async def test_public_reviews_private_encrypted_feedback_idor_and_admin(
    client: AsyncClient,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    user1_headers = await _register_user(client, db_session_factory, username="review_user_1")
    user2_headers = await _register_user(client, db_session_factory, username="review_user_2")
    admin_headers = await _register_user(
        client, db_session_factory, username="review_admin", make_admin=True
    )

    # Guest can submit a public review
    guest_review = await client.post(
        "/api/v1/feedback",
        json={
            "rating": 5,
            "category": "gita_reader",
            "title": "Peaceful reading experience",
            "message": "The focus reader and Sanskrit shlokas are clear and uplifting.",
            "author_name": "Guest Reader",
            "is_public": True,
        },
    )
    assert guest_review.status_code == 201
    assert guest_review.json()["author_name"] == "Guest Reader"

    # Guest can also submit a rating-only public review without signing in
    guest_star_only = await client.post(
        "/api/v1/feedback",
        json={
            "rating": 4,
            "category": "general",
            "message": "",
            "is_public": True,
        },
    )
    assert guest_star_only.status_code == 201
    assert guest_star_only.json()["author_name"] == "Anonymous Seeker"

    # Authenticated user submits a private bug feedback (encrypted at rest)
    private_fb = await client.post(
        "/api/v1/feedback",
        headers=user1_headers,
        json={
            "rating": 3,
            "category": "bug",
            "title": "Audio speed preference",
            "message": "Please keep my speed setting across refreshes.",
            "is_public": False,
        },
    )
    assert private_fb.status_code == 201
    private_id = private_fb.json()["id"]
    assert private_fb.json()["is_public"] is False
    assert private_fb.json()["is_owner"] is True

    # Confirm private message is encrypted at rest in DB
    async with db_session_factory() as session:
        row = (
            await session.execute(
                select(UserFeedback).where(UserFeedback.id == UUID(private_id))
            )
        ).scalar_one()
        assert row.message.startswith("enc:v1:")
        assert "speed setting" not in row.message

    # Public listing only returns public review, NOT private encrypted feedback
    public_list = await client.get("/api/v1/feedback")
    assert public_list.status_code == 200
    pub_body = public_list.json()
    assert pub_body["total_reviews"] == 2
    assert pub_body["average_rating"] == 4.5
    assert pub_body["rating_counts"]["5"] == 1
    assert pub_body["rating_counts"]["4"] == 1
    assert len(pub_body["items"]) == 2
    assert pub_body["items"][1]["title"] == "Peaceful reading experience"

    # User1 sees decrypted private feedback in /feedback/mine
    mine = await client.get("/api/v1/feedback/mine", headers=user1_headers)
    assert mine.status_code == 200
    assert len(mine.json()) == 1
    assert mine.json()[0]["message"] == "Please keep my speed setting across refreshes."

    # IDOR: User2 cannot delete User1's feedback
    idor_del = await client.delete(f"/api/v1/feedback/{private_id}", headers=user2_headers)
    assert idor_del.status_code == 403

    # Admin sees all feedback including private items and can respond
    admin_list = await client.get("/api/v1/admin/feedback", headers=admin_headers)
    assert admin_list.status_code == 200
    assert len(admin_list.json()) == 3

    admin_patch = await client.patch(
        f"/api/v1/admin/feedback/{private_id}",
        headers=admin_headers,
        json={"status": "reviewed", "admin_note": "Saved to localStorage now!"},
    )
    assert admin_patch.status_code == 200
    assert admin_patch.json()["status"] == "reviewed"
    assert admin_patch.json()["admin_note"] == "Saved to localStorage now!"

    # Owner can delete their own feedback
    owner_del = await client.delete(f"/api/v1/feedback/{private_id}", headers=user1_headers)
    assert owner_del.status_code == 204
