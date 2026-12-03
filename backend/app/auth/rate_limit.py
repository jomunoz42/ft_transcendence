"""In-memory sliding-window rate limiter for public API keys."""

import threading
import time

from fastapi import Depends, HTTPException, status

from app.auth.api_key import api_key_user
from app.db.models import User

WINDOW_SECONDS = 60
MAX_REQUESTS = 60

_buckets: dict[int, list[float]] = {}
_lock = threading.Lock()


def rate_limit(user: User = Depends(api_key_user)) -> None:
    """Raise 429 if this user has exceeded MAX_REQUESTS in the last WINDOW_SECONDS.

    Runs *after* api_key_user so only authenticated requests consume a slot.
    """
    now = time.monotonic()
    cutoff = now - WINDOW_SECONDS

    with _lock:
        bucket = _buckets.get(user.id, [])
        bucket = [t for t in bucket if t > cutoff]
        if len(bucket) >= MAX_REQUESTS:
            _buckets[user.id] = bucket
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Rate limit exceeded",
                headers={"Retry-After": str(WINDOW_SECONDS)},
            )
        bucket.append(now)
        _buckets[user.id] = bucket

        # Prune empty buckets to avoid unbounded growth
        empty = [k for k, v in _buckets.items() if not v]
        for k in empty:
            del _buckets[k]
