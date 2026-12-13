import base64
import hashlib
import hmac
import json
import os
from typing import Any
from uuid import UUID

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from fastapi import status

from app.core.config import Settings
from app.core.errors import AppError

ENC_PREFIX = "enc:v1:"
_SYSTEM_NAMESPACE_UUID = UUID("00000000-0000-0000-0000-000000000001")


def _root_key(settings: Settings) -> bytes:
    raw = (settings.encryption_master_key or "").strip()
    source = raw.encode("utf-8") if raw else settings.jwt_secret_key.encode("utf-8")
    return HKDF(
        algorithm=hashes.SHA256(),
        length=32,
        salt=b"sps-root-encryption-salt-v1",
        info=b"sps-master-encryption-key-v1",
    ).derive(source)


def _derive_dek(settings: Settings, *, user_id: UUID, purpose: str) -> bytes:
    return HKDF(
        algorithm=hashes.SHA256(),
        length=32,
        salt=user_id.bytes,
        info=f"sps-dek-v1:{purpose}".encode(),
    ).derive(_root_key(settings))


def _build_aad(user_id: UUID, purpose: str) -> bytes:
    return f"{user_id}:{purpose}".encode()


def is_encrypted(value: str | None) -> bool:
    return bool(value and value.startswith(ENC_PREFIX))


def encrypt_user_text(
    plaintext: str,
    *,
    settings: Settings,
    user_id: UUID,
    purpose: str,
) -> str:
    """Encrypt sensitive user text with per-user AES-256-GCM authenticated encryption."""
    if is_encrypted(plaintext):
        return plaintext
    key = _derive_dek(settings, user_id=user_id, purpose=purpose)
    nonce = os.urandom(12)
    aad = _build_aad(user_id, purpose)
    ct = AESGCM(key).encrypt(nonce, plaintext.encode("utf-8"), aad)
    token = base64.urlsafe_b64encode(nonce + ct).decode("ascii")
    return f"{ENC_PREFIX}{token}"


def decrypt_user_text(
    value: str,
    *,
    settings: Settings,
    user_id: UUID,
    purpose: str,
) -> str:
    """Decrypt enc:v1 ciphertext bound to (user_id, purpose), preserving legacy plaintext."""
    if not is_encrypted(value):
        return value
    encoded = value.removeprefix(ENC_PREFIX)
    try:
        raw = base64.urlsafe_b64decode(encoded.encode("ascii"))
        nonce, ct = raw[:12], raw[12:]
        key = _derive_dek(settings, user_id=user_id, purpose=purpose)
        aad = _build_aad(user_id, purpose)
        pt = AESGCM(key).decrypt(nonce, ct, aad)
        return pt.decode("utf-8")
    except (ValueError, InvalidTag) as exc:
        raise AppError(
            code="decryption_failed",
            message="Protected record failed integrity verification.",
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        ) from exc


def encrypt_user_json(
    payload: dict[str, Any] | None,
    *,
    settings: Settings,
    user_id: UUID,
    purpose: str,
) -> dict[str, Any] | None:
    if payload is None:
        return None
    if "_enc" in payload and len(payload) == 1 and isinstance(payload["_enc"], str):
        return payload
    serialized = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    return {
        "_enc": encrypt_user_text(
            serialized,
            settings=settings,
            user_id=user_id,
            purpose=purpose,
        )
    }


def decrypt_user_json(
    payload: dict[str, Any] | None,
    *,
    settings: Settings,
    user_id: UUID,
    purpose: str,
) -> dict[str, Any] | None:
    if payload is None:
        return None
    enc_val = payload.get("_enc")
    if isinstance(enc_val, str) and len(payload) == 1 and is_encrypted(enc_val):
        raw_json = decrypt_user_text(
            enc_val,
            settings=settings,
            user_id=user_id,
            purpose=purpose,
        )
        parsed = json.loads(raw_json)
        return parsed if isinstance(parsed, dict) else {}
    return payload


def encrypt_audit_metadata(
    metadata: dict[str, Any] | None,
    *,
    settings: Settings,
    actor_user_id: UUID | None,
) -> dict[str, Any]:
    data = metadata or {}
    if not data:
        return {}
    scope_id = actor_user_id or _SYSTEM_NAMESPACE_UUID
    encrypted = encrypt_user_json(
        data,
        settings=settings,
        user_id=scope_id,
        purpose="audit_meta",
    )
    return encrypted or {}


def decrypt_audit_metadata(
    metadata: dict[str, Any] | None,
    *,
    settings: Settings,
    actor_user_id: UUID | None,
) -> dict[str, Any]:
    if not metadata:
        return {}
    scope_id = actor_user_id or _SYSTEM_NAMESPACE_UUID
    return (
        decrypt_user_json(
            metadata,
            settings=settings,
            user_id=scope_id,
            purpose="audit_meta",
        )
        or {}
    )


def pseudonymize_tracking_value(
    value: str,
    *,
    settings: Settings,
    namespace: str = "tracking",
) -> str:
    """One-way keyed HMAC-SHA256 pseudonym so Redis/tracking never store raw IPs."""
    key = HKDF(
        algorithm=hashes.SHA256(),
        length=32,
        salt=namespace.encode("utf-8"),
        info=b"sps-tracking-hmac-v1",
    ).derive(_root_key(settings))
    return hmac.new(key, value.encode("utf-8"), hashlib.sha256).hexdigest()[:32]
