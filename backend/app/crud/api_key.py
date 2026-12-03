"""CRUD for public API key management."""

import hashlib
import secrets

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import ApiKey
from app import errors


def _hash(key: str) -> str:
    return hashlib.sha256(key.encode()).hexdigest()


def create_api_key(session: Session, user_id: int, label: str) -> tuple[ApiKey, str]:
    """Create a new API key. Returns (key_row, raw_key). The raw key is shown once."""
    raw_key = secrets.token_urlsafe(32)
    api_key = ApiKey(user_id=user_id, key_hash=_hash(raw_key), label=label)
    session.add(api_key)
    session.flush()
    return api_key, raw_key


def list_api_keys(session: Session, user_id: int) -> list[ApiKey]:
    """All keys for this user (including revoked), newest first."""
    return list(session.scalars(
        select(ApiKey).where(ApiKey.user_id == user_id).order_by(ApiKey.created_at.desc())
    ))


def revoke_api_key(session: Session, user_id: int, key_id: int) -> None:
    """Revoke a key. 404 if not found or not owned by this user."""
    from sqlalchemy import func
    api_key = session.scalar(
        select(ApiKey).where(ApiKey.id == key_id, ApiKey.user_id == user_id)
    )
    if api_key is None:
        raise errors.HTTP_404_NOT_FOUND
    if api_key.revoked_at is not None:
        return  # already revoked
    api_key.revoked_at = func.now()
