"""API key authentication: resolve a Bearer token to a User."""

from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.auth.sessions import _hash
from app.db import get_session
from app.db.models import ApiKey, User
from app import errors

_bearer = HTTPBearer(auto_error=False)


def api_key_user(
    session: Session = Depends(get_session),
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
) -> User:
    """The user this API key belongs to; 401 if missing, unknown, or revoked."""
    if credentials is None:
        raise errors.HTTP_401_UNAUTHORIZED
    raw_key = credentials.credentials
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
    session.commit()
    return api_key.user
