# Backend Development

Backend workspace for **ft_transcendence**, primarily maintained by Victor.

## Stack

- Python 3.14
- FastAPI
- Uvicorn
- Docker

PostgreSQL and SQLAlchemy are wired up, and Alembic migrations are present in `backend/alembic/versions/`.

## Current State

`GET /health` queries the database on every call: 200 with `{"status": "ok", "database": "ok"}` when it is reachable, 503 with `{"status": "error", "database": "unreachable"}` when it is not.

`app/db/__init__.py` is the single place an engine is built and sessions are handed out. Anything needing a session depends on `get_session`; nothing else creates its own engine.

Database and authentication details are documented under `docs/andre_docs_code/`;
this page focuses on running and testing the backend transport.

## Public API

The public API is available at `/api/public/v1/` and requires API key authentication via `Authorization: Bearer <key>` header.

#### API Key Management

Session-authenticated users manage their keys at `/api/v1/api-keys`:

- `POST /api/v1/api-keys` — create a key (raw key returned once, then hashed)
- `GET /api/v1/api-keys` — list keys (no raw keys exposed)
- `DELETE /api/v1/api-keys/{key_id}` — revoke a key

#### Endpoints

| Method | Path | Description |
|--------|------|-------------|
| GET | `/profiles` | Paginated profile list (excludes deleted users) |
| GET | `/profiles/me` | Own profile |
| GET | `/profiles/{user_id}` | Other profile (block check, deleted check) |
| GET | `/search/songs` | Paginated song search |
| GET | `/profiles/me/top10` | Own top 10 |
| POST | `/profiles/me/top10` | Add entry |
| PUT | `/profiles/me/top10/{top10_id}` | Update rank |
| DELETE | `/profiles/me/top10/{top10_id}` | Remove entry |
| GET | `/profiles/{user_id}/top10` | Other's top 10 (friends or public only) |

#### Usage

Create a key (requires a logged-in session cookie):

```bash
curl -b cookies.txt https://myplaylist.localhost:8443/api/v1/api-keys \
  -H "Content-Type: application/json" \
  -d '{"label": "my script"}'
# → {"id": 1, "label": "my script", "key": "abc123...", ...}
```

Use the key on public endpoints:

```bash
curl https://myplaylist.localhost:8443/api/public/v1/profiles \
  -H "Authorization: Bearer abc123..."

# Search saved catalog songs (returns existing song IDs; no Spotify call)
curl "https://myplaylist.localhost:8443/api/public/v1/search/songs?q=bohemian+rhapsody" \
  -H "Authorization: Bearer abc123..."

# Add a song to your top 10 using its song_id from search results
curl https://myplaylist.localhost:8443/api/public/v1/profiles/me/top10 \
  -H "Authorization: Bearer abc123..." \
  -H "Content-Type: application/json" \
  -d '{"song_id": 42, "rank": 1}'

curl https://myplaylist.localhost:8443/api/public/v1/profiles/me/top10 \
  -H "Authorization: Bearer abc123..."
```

Revoke a key:

```bash
curl -X DELETE -b cookies.txt https://myplaylist.localhost:8443/api/v1/api-keys/1
```

#### Rate Limiting

60 requests per minute per user. In-memory sliding window, keyed by authenticated user ID. Returns 429 with `Retry-After: 60` when exceeded.

#### Documentation

Interactive docs at `/api/public/v1/docs` (Swagger) and `/api/public/v1/redoc`. Only public API routes are shown. The default `/docs` and `/redoc` are disabled — internal endpoints are not exposed.

#### Access Rules

- Blocked users get 404 on profile lookups; inaccessible Top 10s return 403
- Private top10 is visible only to the owner and their friends
- Deleted users are excluded from all responses

## WebSocket Transport

`/ws` provides authenticated, server-driven friend presence. The default
transport URL for the documented Compose deployment is
`wss://myplaylist.localhost:8443/ws`;
browser login uses a Secure cookie. Follow the HTTPS setup described in the
contract when testing the full flow.
Client text and binary frames are ignored; there is no echo or broadcast command.

Start with the [frontend presence contract](../docs/presence-contract.md) for:

- Development URLs, allowed origins, and browser cookie authentication.
- Exact initial/replacement snapshot and online/offline event schemas.
- Multiple tabs, session expiry, logout, and reconnect behavior.
- A framework-independent JavaScript client and two-account manual test.

The [realtime architecture](../docs/realtime.md) covers the process-local
connection manager, serialized presence dispatcher, session validation,
friendship refresh, timeouts, retries, and limitations. The
[issue #7 audit](../docs/presence-audit.md) maps acceptance criteria to tests.

Presence comes from registered sockets, not the profile `is_online` or
`last_seen_at` columns. Use one backend worker. Authentication is checked before
acceptance, before every outbound frame, and periodically while connected.
Committed logout immediately disconnects sockets for that session; independent
login sessions remain connected.

## Private messaging

The [messaging contract](../docs/private-messaging.md) documents the authenticated
REST endpoints, cursor pagination, friends-only sending, blocking, GDPR behavior
and the `messages_changed` event on the existing `/ws` connection. Run one backend
worker; REST is authoritative and clients recover missed events by refreshing.

## Tests

```bash
make test        # from the repo root
```

Runs pytest inside the backend container. `backend/` is bind-mounted into the image, so edits do not need a rebuild.

Run only the transport tests without starting PostgreSQL:

```bash
docker compose run --rm --no-deps backend pytest tests/test_websocket.py
```

The transport tests exercise the FastAPI ASGI application in-process. The
query tests use isolated SQLite databases; they are not PostgreSQL verification.
Run the focused suite from `backend/` with:

```bash
DATABASE_URL=sqlite:///:memory: python -m pytest -q tests/test_connection_manager.py tests/test_websocket.py tests/test_websocket_auth.py tests/test_presence.py tests/test_presence_dispatcher.py tests/test_presence_resilience.py tests/test_realtime_config.py tests/test_websocket_postgres.py tests/test_realtime_lifecycle.py
```

With a PostgreSQL `DATABASE_URL`, `test_websocket_postgres.py` instead exercises
real committed sessions, the cookie handshake and friendship visibility in a
temporary schema (CREATE SCHEMA permission required). It skips explicitly for
SQLite. It does not replace the project's PostgreSQL migration/session tests.

## Manual WebSocket Check

Follow the [two-account browser recipe](../docs/presence-contract.md#reproducible-two-account-browser-test-no-frontend-changes).
It uses real login cookies, committed accepted friendships, and the documented
presence frames. It does not require frontend changes or client broadcasts.

## Run Locally

From `backend/`:

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload
```

## Coding practices

#### Routes
```python
from fastapi import APIRouter, Depends

router = APIRouter()

@router.get("")
def get_all():
	...
```

#### Error handling

All errors live in `app/errors/__init__.py`. Import the module, raise directly:

```python
from app import errors

# Pre-built HTTPException instances — no parentheses
raise errors.HTTP_404_NOT_FOUND
raise errors.HTTP_422_UNPROCESSABLE_CONTENT
raise errors.HTTP_409_CONFLICT

# Dynamic errors — functions that return an HTTPException
raise errors.http_422_registration("email", "not a valid email address")
```

No custom exception classes. No `try/except` wrappers to convert exceptions into
HTTP responses. Do not catch DB errors in crud functions — let them bubble up as
500s with a full traceback in server logs.

#### Session commits

Routes call `session.commit()` explicitly before returning. This guarantees the
commit succeeds before the client gets a 200. If the commit fails, the client
gets a 500 — not a false success.

Rule functions and crud use `session.flush()` to surface DB errors early without
committing. The route is the only place that commits.
