from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.core.dependencies import get_current_user
from app.modules.auth.models import User
from app.modules.users.schemas import (
    UpdateUserPreferencesRequest,
    UpdateUserProfileRequest,
    UserPreferencesSchema,
    UserProfile,
)
from app.modules.users.service import (
    get_or_create_preferences,
    update_user_preferences,
    update_user_profile,
)

router = APIRouter(prefix="/users", tags=["Users"])


@router.get("/me", response_model=UserProfile)
async def get_me(current_user: Annotated[User, Depends(get_current_user)]) -> UserProfile:
    return UserProfile.model_validate(current_user)


@router.patch("/me", response_model=UserProfile)
async def patch_me(
    payload: UpdateUserProfileRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> UserProfile:
    return await update_user_profile(db, user=current_user, payload=payload)


@router.get("/me/preferences", response_model=UserPreferencesSchema)
async def get_my_preferences(
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> UserPreferencesSchema:
    prefs = await get_or_create_preferences(db, user=current_user, settings=settings)
    return UserPreferencesSchema.model_validate(prefs)


@router.patch("/me/preferences", response_model=UserPreferencesSchema)
async def patch_my_preferences(
    payload: UpdateUserPreferencesRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> UserPreferencesSchema:
    return await update_user_preferences(
        db,
        user=current_user,
        payload=payload,
        settings=settings,
    )
