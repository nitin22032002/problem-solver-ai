from typing import Any
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.crypto import encrypt_audit_metadata
from app.core.logging import request_id_ctx
from app.modules.audit.models import AuditLog


async def record_audit_event(
    db: AsyncSession,
    *,
    actor_user_id: UUID | None,
    action: str,
    target_type: str,
    target_id: str | None = None,
    metadata: dict[str, Any] | None = None,
    settings: Settings | None = None,
) -> AuditLog:
    """Persist a structured audit log entry with encrypted tracking metadata."""
    active_settings = settings or get_settings()
    encrypted_meta = encrypt_audit_metadata(
        metadata,
        settings=active_settings,
        actor_user_id=actor_user_id,
    )
    entry = AuditLog(
        actor_user_id=actor_user_id,
        action=action,
        target_type=target_type,
        target_id=target_id,
        metadata_=encrypted_meta,
        request_id=request_id_ctx.get(),
    )
    db.add(entry)
    return entry
