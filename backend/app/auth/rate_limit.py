"""In-memory sliding-window rate limiter for public API keys."""

import threading
import time

from fastapi import Depends

from app.auth.api_key import api_key_user
from app.db.models import User
from app import errors

WINDOW_SECONDS = 60
MAX_REQUESTS = 60

_buckets: dict[int, list[float]] = {}
_lock = threading.Lock()


def rate_limit(user: User = Depends(api_key_user)) -> None:
    """Raise 429 if this user has exceeded MAX_REQUESTS in the last WINDOW_SECONDS.

    Runs *after* api_key_user so only authenticated requests consume a slot.
    """
    with _lock:
        now = time.monotonic()
        cutoff = now - WINDOW_SECONDS
        bucket = _buckets.get(user.id, [])
        bucket = [t for t in bucket if t > cutoff]
        if len(bucket) >= MAX_REQUESTS:
            _buckets[user.id] = bucket
            raise errors.HTTP_429_RATE_LIMIT
        bucket.append(now)
        _buckets[user.id] = bucket

        # Evict buckets whose newest timestamp is outside the window
        stale = [k for k, v in _buckets.items() if v[-1] <= cutoff]
        for k in stale:
            del _buckets[k]
