"""API key authentication: resolve a Bearer token to a User."""

import hashlib

from fastapi import Depends, Header
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db import get_session
from app.db.models import ApiKey, User
from app import errors


def _hash(key: str) -> str:
    return hashlib.sha256(key.encode()).hexdigest()


def api_key_user(
    session: Session = Depends(get_session),
    authorization: str | None = Header(default=None),
) -> User:
    """The user this API key belongs to; 401 if missing, unknown, or revoked."""
    if not authorization or not authorization.startswith("Bearer "):
        raise errors.HTTP_401_UNAUTHORIZED
    raw_key = authorization[7:]
    if not raw_key:
        raise errors.HTTP_401_UNAUTHORIZED
    api_key = session.scalar(
        select(ApiKey).where(ApiKey.key_hash == _hash(raw_key), ApiKey.revoked_at.is_(None))
    )
    if api_key is None:
        raise errors.HTTP_401_UNAUTHORIZED
    if api_key.user.deleted_at is not None:
        raise errors.HTTP_401_USER_DELETED
    api_key.last_used_at = func.now()
    return api_key.user
