"""In-memory sliding-window rate limiter for public API keys."""

import hashlib
import time

from fastapi import Header, HTTPException, status

WINDOW_SECONDS = 60
MAX_REQUESTS = 60

_buckets: dict[str, list[float]] = {}


def rate_limit(authorization: str | None = Header(default=None)) -> None:
    """Raise 429 if this key has exceeded MAX_REQUESTS in the last WINDOW_SECONDS."""
    if not authorization or not authorization.startswith("Bearer "):
        return  # let api_key_user handle the 401
    key_id = hashlib.sha256(authorization[7:].encode()).hexdigest()[:16]
    now = time.monotonic()
    cutoff = now - WINDOW_SECONDS
    bucket = _buckets.setdefault(key_id, [])
    _buckets[key_id] = bucket = [t for t in bucket if t > cutoff]
    if len(bucket) >= MAX_REQUESTS:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Rate limit exceeded",
            headers={"Retry-After": str(WINDOW_SECONDS)},
        )
    bucket.append(now)
