# Architecture and database schema

[Back to the README](../README.md)

## System Architecture

```mermaid
flowchart LR
    browser["User browser"]
    api_client["External API client<br/>Bearer API key"]
    operator["Host loopback<br/>127.0.0.1"]
    spotify["Spotify Accounts + Web API<br/>(external provider)"]
    ft42["42 OAuth + profile API<br/>(external provider)"]

    subgraph compose["Docker Compose default network"]
        caddy["Caddy<br/>TLS termination + HTTP redirect<br/>host ports 8080, 8443 by default"]
        frontend["React + TypeScript<br/>Vite :5173 (internal only)"]
        backend["Python + FastAPI<br/>SQLAlchemy + Alembic<br/>:8000 (internal only)"]
        postgres[("PostgreSQL 17<br/>:5432")]
        prometheus["Prometheus<br/>:9090"]
        grafana["Grafana<br/>:3000"]
    end

    subgraph storage["Persistent named volumes"]
        caddy_vol["caddy_data + caddy_config"]
        postgres_vol["postgres_data"]
        prometheus_vol["prometheus_data"]
        grafana_vol["grafana_data"]
    end

    browser -->|"HTTP :8080 default (redirect to HTTPS)"| caddy
    browser -->|"HTTPS / WSS :8443 default"| caddy
    api_client -->|"HTTPS /api/public/v1/*"| caddy
    caddy -->|"HTTP :5173 (UI)"| frontend
    caddy -->|"HTTP REST / WS :8000<br/>/api/* and /ws"| backend
    backend -->|"SQLAlchemy / Alembic<br/>TCP :5432"| postgres
    backend -->|"HTTPS token + song search"| spotify
    browser -->|"HTTPS authorization + consent"| ft42
    ft42 -->|"HTTPS callback via Caddy"| caddy
    backend -->|"HTTPS code exchange + profile"| ft42
    prometheus -->|"HTTP GET :8000/metrics<br/>every 15 seconds"| backend
    grafana -->|"HTTP queries :9090"| prometheus
    operator -->|"127.0.0.1:5432 (default)"| postgres
    operator -->|"127.0.0.1:9090"| prometheus
    operator -->|"127.0.0.1:3000"| grafana
    caddy -.- caddy_vol
    postgres -.- postgres_vol
    prometheus -.- prometheus_vol
    grafana -.- grafana_vol
```

Caddy serves the Vite frontend and sends `/api/*` and `/ws` directly to FastAPI. Browser traffic uses HTTPS/WSS; proxy traffic inside Compose uses HTTP/WS. Only Caddy publishes ports on all host interfaces. `HTTP_PORT` and `HTTPS_PORT` can change its published host ports without changing its internal 80/443 listeners. PostgreSQL, Prometheus, and Grafana publish loopback-only ports; the frontend and backend have no host ports. The PostgreSQL host port defaults to 5432 and can be changed with `POSTGRES_PORT`. The backend runs Alembic migrations before starting. Spotify song search and 42 OAuth are the external provider integrations shown here. For 42 login, the browser visits the provider's consent page, its callback returns through Caddy, and the backend exchanges the code and fetches the profile over HTTPS. External clients use an API key on `/api/public/v1/*`; session-authenticated API routes manage keys. Uploaded avatars are stored in PostgreSQL, and confirmed account deletion permanently removes the user row and its dependent data.

## Database Schema

PostgreSQL, accessed only through the SQLAlchemy ORM. Every table is a class in `backend/app/db/models.py`.

```mermaid
erDiagram
    users ||--|| profiles : "has"
    users ||--o{ sessions : "logs in with"
    users ||--o{ top10_entries : "ranks"
    songs ||--o{ top10_entries : "is ranked in"
    users ||--o{ friendships : "asks / is asked"
    users ||--o{ blocks : "blocks / is blocked"
    users ||--o{ top10_comments : "owns / writes"
    users ||--o{ top10_reactions : "owns / reacts"
    users ||--o{ notifications : "receives / causes"
    users ||--o{ messages : "sends / receives"
    users ||--o| avatars : "uploads"
    users ||--o{ oauth_accounts : "logs in with"
    users ||--o{ api_keys : "issues"
    users ||--o| privacy_deletion_requests : "confirms deletion with"

    users {
        bigint id PK
        varchar email UK
        varchar password_hash
        int failed_login_count
        timestamptz locked_until
        timestamptz deleted_at
    }
    profiles {
        bigint id PK
        bigint user_id FK,UK
        varchar display_name
        varchar avatar_url
        boolean is_top10_public
    }
    sessions {
        bigint id PK
        bigint user_id FK
        varchar token_hash UK
        timestamptz expires_at
    }
    songs {
        bigint id PK
        varchar provider
        varchar provider_id
        varchar title
        varchar artist
    }
    top10_entries {
        bigint id PK
        bigint user_id FK
        bigint song_id FK
        int rank "1-10, unique per user"
    }
    friendships {
        bigint id PK
        bigint requester_id FK
        bigint addressee_id FK
        varchar status "pending, accepted, declined"
    }
    blocks {
        bigint blocker_id PK,FK
        bigint blocked_id PK,FK
    }
    top10_comments {
        bigint id PK
        bigint top10_owner_id FK
        bigint author_id FK
        varchar body
    }
    top10_reactions {
        bigint id PK
        bigint top10_owner_id FK
        bigint author_id FK
        varchar reaction "like or dislike"
    }
    notifications {
        bigint id PK
        bigint recipient_id FK
        bigint actor_id FK "may be empty"
        varchar event_type
        varchar event_key
        timestamptz read_at
    }
    messages {
        bigint id PK
        bigint sender_id FK
        bigint recipient_id FK
        varchar body "1-1000 chars"
        timestamptz created_at
    }
    avatars {
        bigint user_id PK,FK
        bytea data "256x256 WebP"
        timestamptz updated_at
    }
    oauth_accounts {
        varchar provider PK "42"
        varchar provider_id PK
        bigint user_id FK
    }
    api_keys {
        bigint id PK
        bigint user_id FK
        varchar key_hash UK "SHA-256"
        varchar label "max 100 chars"
        timestamptz revoked_at
    }
    privacy_deletion_requests {
        bigint user_id PK,FK
        varchar token_hash "64 chars"
        timestamptz requested_at
        timestamptz expires_at
    }
```

| Table | Holds | Key fields and rules |
| --- | --- | --- |
| `users` | Accounts | `email` unique and lowercase, `password_hash` (Argon2; null for OAuth-only accounts), failed login counter and `locked_until` for lockout; `deleted_at` is a legacy marker, while confirmed deletion removes the row |
| `profiles` | Public profile, one per user | `display_name`, `avatar_url`, `bio`, `is_top10_public` |
| `sessions` | Logged-in browsers | `token_hash` (SHA-256 of the cookie token; the token itself is never stored), `expires_at` |
| `songs` | Songs from Spotify or added by hand | unique `(provider, provider_id)`, `title`, `artist`, `album`, `cover_url` |
| `top10_entries` | A user's Top 10 | `rank` 1 to 10; each rank and each song at most once per user |
| `friendships` | Friend requests and friends | `requester_id`, `addressee_id`, `status` pending / accepted / declined; one row per pair whatever the direction; nobody can befriend themselves |
| `blocks` | Who blocked whom | primary key `(blocker_id, blocked_id)`; nobody can block themselves |
| `top10_comments` | Comments on a Top 10 | `top10_owner_id`, `author_id`, `body` (never blank) |
| `top10_reactions` | Like or dislike on a Top 10 | one reaction per user per Top 10; `like` or `dislike` only; not on your own Top 10 |
| `notifications` | Events shown to a user (friend requests, comments, reactions, messages) | `recipient_id`, `actor_id` (who caused it, may be empty), `event_type`, `message`, `read_at`; unique `(recipient_id, event_key)` so the same event is stored once; index on `(recipient_id, created_at)` for the newest-first list |
| `messages` | Private chat messages between two users | `sender_id`, `recipient_id`, `body` (1 to 1000 characters, never blank), `created_at`; nobody can message themselves; index on `(sender_id, recipient_id, created_at, id)` for a conversation, newest first |
| `avatars` | Uploaded profile pictures, at most one per user | `user_id` (primary key), `data` (the image re-encoded to a 256x256 WebP, metadata removed), `updated_at`; without a row, `profiles.avatar_url` points at the default image |
| `oauth_accounts` | Links a 42 account to a local user | primary key `(provider, provider_id)`, so one 42 account maps to one user; `user_id`; no 42 tokens are stored |
| `api_keys` | Keys for the secured Public API | `user_id`, SHA-256 `key_hash` (never the raw key), `label` (up to 100 characters), `created_at`, `last_used_at`, `revoked_at`; revocation retains metadata |
| `privacy_deletion_requests` | Latest emailed account-deletion challenge per user | `user_id` primary/foreign key, SHA-256 `token_hash` (64 characters), `requested_at`, `expires_at`; the raw challenge is not stored |

Types: ids and foreign keys are `BIGINT`, text fields are `VARCHAR`, times are `TIMESTAMPTZ` (with time zone), flags are `BOOLEAN`, other numbers (`rank`, `failed_login_count`, `duration_ms`) are `INTEGER`, and `avatars.data` is `BYTEA` (raw bytes).

Deleting a user's row deletes their profile, sessions, API keys, pending deletion request, Top 10, friendships, blocks, comments, reactions, received notifications, messages they sent or received, avatar and 42 login links (`ON DELETE CASCADE`). Ending a friendship keeps the messages. Notifications they caused for others stay, with `actor_id` cleared and the remaining notification text and source key anonymized. Account deletion from the app requires an emailed confirmation challenge and hard-deletes the user row. A song cannot be deleted while it is in someone's Top 10 (`ON DELETE RESTRICT`).

The authenticated GDPR JSON export is currently **format version 7**. It
contains the requester's account, profile, optional WebP avatar (Base64),
deletion-request timestamps, Top 10 with song identity, friendships, outbound
blocks, authored comments, reactions, received notifications, messages sent or
received, linked 42 identities, and API-key **metadata** (label and timestamps).
It excludes raw API keys, key hashes, deletion challenges, passwords, session
tokens and other users' private data. See `backend/app/privacy.py` and the
[privacy acceptance record](privacy-acceptance.md).

The rules above are enforced by PostgreSQL itself (unique indexes, `CHECK` constraints, foreign keys), not only by the application code, so concurrent requests cannot break them.

### ORM and migrations

- **Models** (`backend/app/db/models.py`): SQLAlchemy 2 declarative classes with typed columns and relationships, for example `user.profile`, `friendship.requester`, `comment.author`. Routes and helpers read and write through these classes; the app sends no hand-written SQL (checked by `backend/tests/test_orm_end_to_end.py`).
- **Migrations** (`backend/alembic/versions/`): Alembic compares the models with the database and generates one migration per schema change. `make migrate` runs `alembic upgrade head` and brings an empty or old database to the current schema.
- **Changing the schema**: edit the model, generate a migration with `alembic revision --autogenerate`, review it, then run `make migrate`. `alembic check` reports any model change that has no migration yet.
