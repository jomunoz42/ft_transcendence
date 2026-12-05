*This project has been created as part of the 42 curriculum by jomunoz, vibarre, andcarva, pbongiov.*

# ft_transcendence

## Description

**MyPlaylist** is a music-focused social application. Members build a ranked
Top 10 of favourite songs, discover tracks through Spotify or the saved
catalog, and connect through profiles, friendships, online presence, private
messages, notifications, comments and reactions. Its purpose is to make
personal music lists a way to discover music through other people. Members can
edit profiles and avatars, choose Top 10 visibility, use password or 42 OAuth
login, export their data and request confirmed account deletion. An API-key
protected Public API lets users read profiles and songs and manage their own
Top 10 from another client.

The application has a React frontend, FastAPI backend, PostgreSQL database,
multi-user support, and accessible Privacy Policy and Terms of Service pages.
The 42 subject requires at least 14 validated module points. The module table
below separates merged implementation from internal checks and future peer
evaluation.

## Team Information

Git history identifies four developers and the technical areas below. Formal
role assignments and responsibilities must be confirmed by the team; the
original [project worksheet](docs/GROUP_PROJECT_PLAN.md) explicitly marked
its proposed ownership and roles as undecided.

| Member (42 login; Git identity) | Verified development responsibility | Formal role(s) |
| --- | --- | --- |
| João Muñoz (`jomunoz`; Git: `Joao Munoz` / `João Muñoz`) | WebSocket transport, operations, privacy, search, messaging backend and acceptance documentation | Developer; PO/PM/Tech Lead assignment **awaits team confirmation** |
| Victor (`vibarre`; Git: `vickydebondi`) | Backend/API foundation, songs and Top 10, Public API | Developer; PO/PM/Tech Lead assignment **awaits team confirmation** |
| André Lencart (`andcarva`; Git: `andrelencart`) | Data model and migrations, authentication, profiles and social rules | Technical Lead; Developer |
| Pedro Louzada (`pbongiov`; Git: `Pedro Louzada`) | React interface, authentication, friends, chat, avatars and notifications | Developer; PO/PM/Tech Lead assignment **awaits team confirmation** |

The subject requires named Product Owner, Project Manager/Scrum Master and
Technical Lead/Architect roles with their actual responsibilities. The team
must confirm who performed them before this README is submitted for evaluation.

| Required role | Responsibility to confirm against actual team practice |
| --- | --- |
| Product Owner | Product vision, backlog priorities and completed-feature acceptance. |
| Project Manager / Scrum Master | Planning, progress, blockers and team coordination. |
| Technical Lead / Architect | Architecture, technical decisions, quality and critical reviews. |
| Developer (all four members) | Implement, test, review and document assigned work. |

## Project Management

Work is tracked through GitHub Issues and delivered on feature branches and
pull requests. The [agreed team rules](docs/CONTRIBUTING.md) require PR authors
to invite team reviewers, address comments, rebase on `main`, run tests and
merge their own PRs. Issues and PRs record ownership, dependencies, reviews
and blockers. Integration and acceptance findings are kept in `docs/`, including
the [two-user browser acceptance](docs/final-issues-50-51-52-acceptance.md).
The contributing rules mention a group chat, but do not identify its platform
or document a meeting schedule. **Team confirmation required:** actual meeting
cadence, communication platform and formal role distribution.

## Technical Stack

| Area | Choice | Justification |
| --- | --- | --- |
| Frontend | React 19, Vite 8, TypeScript 6; Node 22 image | Components and typed API calls support the interactive UI; Vite provides development reload and production builds. |
| Styling | Tailwind CSS 4 through `@tailwindcss/vite`, plus project CSS | Shared layout utilities meet the correction sheet's styling requirement; project CSS retains colors, themes and component detail. [Usage audit](docs/issue49-frontend-compliance.md). |
| Backend | Python 3.14 image, FastAPI, Uvicorn | FastAPI provides REST validation and WebSocket routes; Uvicorn serves the ASGI app. Python requirements are currently unpinned. |
| Database | PostgreSQL 17 image | Relational constraints preserve accounts, ranked lists and social links under concurrent operations. |
| ORM and migrations | SQLAlchemy 2, Alembic | Typed models centralize database access; migrations version schema changes. |
| Reverse proxy and TLS | Caddy 2 image | One HTTPS/WSS browser origin, local certificates, and routing to internal services. |
| Monitoring | Prometheus 3.7.3, Grafana 12.2.1 images | Backend metrics, dashboards and alerting support operations. |
| Deployment | Docker Compose and Make | Builds and starts the web app, database, proxy and monitoring in one stack. |

Frontend versions are the declared `frontend/package.json` ranges; the lockfile
fixes installed packages. Container tags are in `docker-compose.yml` and the
Dockerfiles. Backend Python packages are unpinned in `backend/requirements.txt`,
so a fresh rebuild can resolve newer versions.

## System Architecture

```mermaid
flowchart LR
    browser["User browser"]
    api_client["External API client<br/>Bearer API key"]
    operator["Host loopback<br/>127.0.0.1"]
    spotify["Spotify Accounts + Web API<br/>(external provider)"]
    ft42["42 OAuth + profile API<br/>(external provider)"]

    subgraph compose["Docker Compose default network"]
        caddy["Caddy<br/>TLS termination + HTTP redirect<br/>host ports 80, 443"]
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

    browser -->|"HTTP :80 (redirect to HTTPS)"| caddy
    browser -->|"HTTPS / WSS :443"| caddy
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

Caddy serves the Vite frontend and sends `/api/*` and `/ws` directly to FastAPI. Browser traffic uses HTTPS/WSS; proxy traffic inside Compose uses HTTP/WS. Only Caddy publishes ports on all host interfaces. PostgreSQL, Prometheus, and Grafana publish loopback-only ports; the frontend and backend have no host ports. The PostgreSQL host port defaults to 5432 and can be changed with `POSTGRES_PORT`. The backend runs Alembic migrations before starting. Spotify song search and 42 OAuth are the external provider integrations shown here. For 42 login, the browser visits the provider's consent page, its callback returns through Caddy, and the backend exchanges the code and fetches the profile over HTTPS. External clients use an API key on `/api/public/v1/*`; browser account settings manage keys. Uploaded avatars are stored in PostgreSQL, and confirmed account deletion permanently removes the user row and its dependent data.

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
| `notifications` | Events shown to a user (friend requests, comments, reactions) | `recipient_id`, `actor_id` (who caused it, may be empty), `event_type`, `message`, `read_at`; unique `(recipient_id, event_key)` so the same event is stored once; index on `(recipient_id, created_at)` for the newest-first list |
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
[privacy acceptance record](docs/privacy-acceptance.md).

The rules above are enforced by PostgreSQL itself (unique indexes, `CHECK` constraints, foreign keys), not only by the application code, so concurrent requests cannot break them.

### ORM and migrations

- **Models** (`backend/app/db/models.py`): SQLAlchemy 2 declarative classes with typed columns and relationships, for example `user.profile`, `friendship.requester`, `comment.author`. Routes and helpers read and write through these classes; the app sends no hand-written SQL (checked by `backend/tests/test_orm_end_to_end.py`).
- **Migrations** (`backend/alembic/versions/`): Alembic compares the models with the database and generates one migration per schema change. `make migrate` runs `alembic upgrade head` and brings an empty or old database to the current schema.
- **Changing the schema**: edit the model, generate a migration with `alembic revision --autogenerate`, review it, then run `make migrate`. `alembic check` reports any model change that has no migration yet.

## Features List

| Feature | Description | Contributor(s) |
| --- | --- | --- |
| Account access and settings | Registration, Argon2 password login, secure session cookies, 42 OAuth, credential changes and session revocation. | André (backend); Pedro (frontend); João (session/browser compliance) |
| Profiles and avatars | Edit profile and visibility; upload, replace, display and remove WebP avatars with default/fallback and block protections. | André (backend); Pedro (avatar/profile UI); João (settings load and browser acceptance) |
| Ranked Top 10 | Add songs from catalog or Spotify, reorder/remove entries, preserve catalog identity, and control list visibility. | Victor (backend song/Top 10 logic and catalog fix); Pedro (search and list UI); João (loading/race and interaction UI) |
| Friendships and blocking | Search people, request/accept/remove friends, block users, and display online status. | André (social rules); Pedro (friends UI); João (presence transport) |
| Private messages | Friends-only chat with persisted history, pagination and live refresh; blocks and unfriend restrict sending. | João (backend and initial UI); Pedro (chat improvements) |
| Comments and reactions | Create/edit/delete comments and like/dislike other users' Top 10 lists. | Victor (Top 10 interaction backend); João (frontend controls); André (social model and validation) |
| Notifications | Persist and display friend, comment, reaction and message events with unread/read state and WebSocket refresh. | João (backend events and real-time transport); Pedro (notification center) |
| Song discovery | Spotify provider search and authenticated saved-catalog filters, sorting and pagination. | Victor (Spotify and catalog identity); João (advanced catalog search); Pedro (search UI) |
| Privacy and legal content | Version 7 JSON export, emailed deletion challenge, confirmed hard deletion, Privacy Policy and Terms screens. | João (privacy flow, export and legal revision); André (OAuth/avatar data models); Pedro (settings and legal UI); Victor (API-key export metadata) |
| Secured Public API | Hashed, revocable keys; 60 requests/minute/user; versioned profile, song search and Top 10 endpoints; filtered OpenAPI docs. | Victor |
| Deployment and observability | Compose/Caddy HTTPS/WSS, PostgreSQL migrations, Prometheus metrics, Grafana dashboard and alert. | João |

## Modules

The chosen implemented set below totals **16 potential points** (6 Major × 2,
4 Minor × 1), above the 14-point minimum. “Implemented” means merged code is
present. Internal validation is revision-specific and does not award official
points; each module must be demonstrated to evaluators. The original worksheet
also proposed a 1-point *complete notification system*. Its current event map
covers friend, comment, reaction and message actions, but not every creation,
update and deletion action described by the subject, so it is **not claimed**.
That original 15-point proposal has been adjusted by removing that candidate
and adding the 2-point secured Public API.

| Chosen module | Type | Potential points | Why and how it is implemented | Internal evidence and remaining evaluation | Contributor(s) |
| --- | --- | ---: | --- | --- | --- |
| Frontend and backend frameworks | Major | 2 | React UI and FastAPI REST/WebSocket server provide the application foundation. | Merged; [mandatory two-user acceptance](docs/issue50-mandatory-acceptance.md) on an earlier revision; final demonstration pending. | Pedro (frontend); Victor, André and João (backend) |
| Real-time features | Major | 2 | One-worker WebSocket manager broadcasts presence and refresh signals, with connection lifecycle handling. | Merged; [presence audit](docs/presence-audit.md) and two-user browser acceptance; final demonstration pending. | João (transport); Pedro (client) |
| User interaction | Major | 2 | Profiles, friend requests/lists and persistent private chat satisfy the three required flows. | Merged; [two-user browser acceptance](docs/final-issues-50-51-52-acceptance.md#issue-52--user-interaction) passed on an earlier revision; final demonstration pending. | André (profiles/friends); João (messaging backend/initial UI); Pedro (UI/chat) |
| Standard user management and authentication | Major | 2 | Profile editing, avatar upload/default, friends and online presence are implemented. | Merged; [profile/avatar acceptance](docs/issue53-89-acceptance.md) passed on a temporary integrated tree; final merged-main demonstration pending. | André (backend); Pedro (UI); João (presence/settings checks) |
| Secured Public API | Major | 2 | API keys, rate limiting, filtered OpenAPI docs and 9 GET/POST/PUT/DELETE routes expose profiles, catalog and Top 10. Separate key auth and bounded access add value for external clients. | Merged in [PR #119](https://github.com/jomunoz42/ft_transcendence/pull/119) with focused key/auth/route tests; live/evaluator demonstration pending. [Usage guide](backend/DEVELOPMENT.md#public-api). | Victor |
| Prometheus and Grafana | Major | 2 | Backend metrics, provisioned dashboard, authenticated loopback Grafana and availability alert support operations. | [Live monitoring acceptance](monitoring/acceptance-evidence.md) passed on an earlier revision; final demonstration pending. | João |
| ORM | Minor | 1 | SQLAlchemy models and Alembic migrations manage relational data and schema changes. | Merged; migration/schema checks and ORM tests exist; final demonstration pending. | André |
| Advanced search | Minor | 1 | Saved-song search supports filters, sorting and pagination with an offline seed. | Merged; [search guide](docs/advanced-search.md) and two-user catalog checks; final demonstration pending. | João (backend); Pedro (UI); Victor (catalog identity fix) |
| OAuth 2.0 | Minor | 1 | 42 callback, local account linking and login UI add an alternative authentication method. | Merged and route-tested; [issue #88](https://github.com/jomunoz42/ft_transcendence/issues/88) records an earlier live HTTPS login through the direct route. Final button-initiated acceptance remains. | André (backend); Pedro (UI) |
| GDPR compliance features | Minor | 1 | Readable JSON export, confirmation email and token-confirmed deletion cover data access and erasure. | Merged; [privacy acceptance](docs/privacy-acceptance.md) covers earlier browser and regression checks; version 7 export requires final demonstration. | João (privacy); André (OAuth/avatar data); Victor (API-key metadata) |

**Point accounting:** 16 implemented candidate points; internal checks cover
specific components and earlier integrated revisions, with no blanket 16-point
validation claim; **official evaluation result: none yet**. The complete
notification module is excluded from all totals.

## Individual Contributions

| Member | Contributions | Challenges and Solutions |
| --- | --- | --- |
| João Muñoz | WebSocket lifecycle, presence, monitoring, HTTPS/Compose, privacy export/deletion, advanced search, sensitive logging, messaging backend/initial UI, Tailwind compliance, Top 10 interaction UI and acceptance documentation. | The original access logs exposed query values; PR #86 filters Uvicorn and Caddy logs and adds process-level regression tests. Privacy export was reconciled with merged OAuth/avatar/API-key data through version 7. See [privacy evidence](docs/privacy-acceptance.md). |
| Victor | Backend/API foundation, songs and Top 10, Spotify search, catalog identity fixes and the secured Public API. | Adding an existing catalog song once created a duplicate row; merged issue #102 fixes preserve its provider and song ID. Public API review added concurrency/rate-limit tests. Personal challenge framing needs Victor's confirmation. |
| André Lencart | Designed the PostgreSQL schema and wrote the SQLAlchemy models and Alembic migrations for accounts, profiles, songs, Top 10, friendships, blocks, comments, reactions, messages, avatars and 42 login links. Built account authentication: registration, Argon2 password hashing, cookie sessions, login lockout, and settings where a password change ends other sessions. Built the 42 OAuth backend, the friendship and blocking rules with their routes, and the profile backend with avatar upload and a default avatar. Wrote the backend integration tests: two users, input validation and concurrent writes through the real app. Helped build presence refresh after friendship changes, the Top 10 in-place reorder, and the 42 accounts in the privacy export. | Concurrent writes (two settings changes, two blocks, or a Top 10 reorder at the same time) could corrupt data or fail; fixed with row locks and a deferrable unique rank constraint so two songs can swap ranks in one update. Friend requests from both sides could create two rows; a unique index on the unordered pair keeps one row, and asking back accepts. Login lockout must save the failed-attempt count even when the login is refused; a test fires concurrent wrong passwords to check it. Four people adding tables at once caused Alembic branch conflicts; migrations were reordered and a test guards against two heads. Stored online status went stale, so the columns were dropped and presence now comes from the live WebSocket connection. See [design notes](docs/andre_docs_code/README.md). |
| Pedro Louzada | React MyPlaylist interface, authentication, friends, notifications, chat improvements, Top 10/search UI and avatar controls. | PR #118 addressed blocked-avatar URL exposure and refreshed directory state after relationship changes; issue #89 browser acceptance records the result. Personal challenge framing needs Pedro's confirmation. |

These are repository-observed technical problems and solutions. Each member
should confirm how they describe their personal challenges during evaluation.

## Instructions

### Prerequisites

- Docker Engine/Desktop with the Docker Compose v2 plugin, or standalone
  `docker-compose` v1.29 as supported by the Makefile
- Make and permission to run Docker; host ports 80 and 443 and loopback ports
  5432, 9090 and 3000 available (or change `POSTGRES_PORT` for PostgreSQL)
- Network access to pull the Python 3.14, Node 22, PostgreSQL 17, Caddy 2,
  Prometheus 3.7.3 and Grafana 12.2.1 images on first build

Host Python and Node installations are unnecessary for `make up`. Docker image
tags and the frontend package lock are the version source; backend Python
dependencies are currently unpinned.

### Environment

Create the local environment file from the committed template:

```bash
cp .env.example .env
```

Fill in the local values in `.env`. This file contains local configuration and secrets and must remain ignored by Git.

Set `POSTGRES_USER`, `POSTGRES_DB` and a private `POSTGRES_PASSWORD`; make
`DATABASE_URL` use the same values and the Compose hostname `postgres`.
Replace `GRAFANA_ADMIN_PASSWORD` and `PRIVACY_TOKEN_SECRET` (at least 32 random
bytes). Set `WEBSOCKET_ALLOWED_ORIGINS` to the exact HTTPS browser origins.
Configure the `SMTP_*` settings for working export/deletion confirmation
emails; [privacy operations](docs/privacy-operations.md) describes the local
Mailpit option. Live Spotify search requires `SPOTIFY_CLIENT_ID` and
`SPOTIFY_CLIENT_SECRET`; saved-catalog search works without them. Live 42 OAuth
requires `FT42_CLIENT_ID`, `FT42_CLIENT_SECRET`, a registered
`FT42_REDIRECT_URI` matching the HTTPS callback, and `FRONTEND_URL`. Do not
commit `.env` or use template passwords and secrets for deployment.

See [realtime development](docs/realtime.md) for WebSocket origins, HTTPS,
presence events, logout behavior, and integration tests.

See [advanced song search](docs/advanced-search.md) for the PostgreSQL search API,
offline demo seed, frontend controls, and verification commands.

### Run

Build and start the complete application:

```bash
make up
```

Compose waits for PostgreSQL to become healthy, then the backend applies pending
Alembic migrations before starting the API. No manual `make migrate` is needed.
Each backend start checks for pending migrations; an up-to-date database keeps
its existing data. If migration fails, the backend logs the error and exits
without serving requests (Compose's restart policy retries it).

Open `https://localhost` (or `https://127.0.0.1`) after trusting the local
certificate as described below. Caddy redirects HTTP on port 80 to HTTPS on
port 443, serves Vite, and forwards `/api/*` and `/ws` to FastAPI, including
WebSocket upgrades. API calls use the page's HTTPS origin and WebSockets use WSS.

Vite and FastAPI have no published host ports; ports 5173 and 8000 are internal
to Docker. Source mounts, Vite hot reload, and backend reload remain available.
Prometheus still scrapes `http://backend:8000/metrics` inside Docker. Existing
`.env` files should set
`WEBSOCKET_ALLOWED_ORIGINS=https://localhost,https://127.0.0.1`; `BACKEND_PORT`
is no longer used. Keep the same hostname throughout login and WebSocket use.

### Trust local HTTPS (once per machine/browser)

Caddy generates certificates automatically and keeps its local CA in the
`caddy_data` volume. After `make up`, run in another terminal:

```bash
mkdir -p .scratch
docker compose exec -T caddy cat /data/caddy/pki/authorities/local/root.crt > .scratch/caddy-root.crt
```

Use `docker-compose` instead if using standalone Compose v1. On Debian/Ubuntu,
trust this public root certificate for command-line clients:

```bash
sudo cp .scratch/caddy-root.crt /usr/local/share/ca-certificates/ft-transcendence-caddy.crt
sudo update-ca-certificates
```

In Chrome, open Settings → Privacy and security → Security → Manage certificates
and import `.scratch/caddy-root.crt` into the local trusted authorities for
identifying websites, then restart Chrome. Other systems can import the same
certificate into their system trust store; see
[Caddy's local HTTPS instructions](https://caddyserver.com/docs/running#local-https-with-docker).
Only export `root.crt`, never the CA private key. `.scratch` is ignored by Git.
`make down` preserves the CA; deleting `caddy_data` (including via `make db-reset`)
requires exporting and trusting the new CA again.

Verify TLS without bypassing certificate validation:

```bash
curl --cacert .scratch/caddy-root.crt -I https://localhost
curl --cacert .scratch/caddy-root.crt -i https://localhost/api/v1/auth/me
```

The second request should return `401` when logged out. In Chrome, verify a trusted
address bar, registration/login/logout, the `Secure` session cookie, HTTPS API
requests, a `wss://localhost/ws` connection with status `101` after login, and
Vite hot reload. Check DevTools for certificate, mixed-content, or WebSocket
errors. Direct HTTP access on ports 8000 and 5173 should fail.

### Request-log privacy

Uvicorn access logging stays enabled. Its HTTP and WebSocket request lines retain
client address, method or connection type, path, protocol and response status,
but omit the **entire query string on every route**, including ordinary routes.
This avoids putting OAuth codes, state values or future query-based credentials
in access logs. The trade-off is that query filters are unavailable when
investigating a request from logs. The filter changes log records only; request
handlers and Prometheus still receive the original query.

Caddy's runtime error logs retain the request method and path but omit the query
from `request.uri` and omit all request headers. This also protects values in
headers such as `Referer` when an upstream fails. Header details are therefore
unavailable in Caddy runtime diagnostics. Caddy access logging is currently
not enabled.

Revalidate both log paths after **upgrading Uvicorn** or **enabling Caddy access
logging**. Run `backend/tests/test_access_logging.py` against a real Uvicorn
worker and `backend/tests/test_caddy_logging.py` with Docker, then inspect
synthetic successful and failed OAuth callback requests. The Uvicorn access
filter suppresses an access record if a future version changes its expected
record shape, so an upgrade must also confirm ordinary access lines still appear.
Other reverse proxies and external log collectors need their own redaction rules.

### Stop and development commands

To stop the application:

```bash
make down
```

Useful development commands:

```bash
make logs
make status
make test
make migrate
```

### Fresh-deployment smoke test

Use a separate checkout and a new, unique Compose project name to isolate
the database and Caddy certificate volumes. Ensure ports 80, 443, 5432,
3000 and 9090 are free. Never run `make db-reset` or `down -v` against
your normal project.

In the disposable checkout, configure `.env` from `.env.example`, including
`GRAFANA_ADMIN_PASSWORD` and the HTTPS WebSocket origins, then:

```bash
# Save the unique project name in this checkout's .env for all terminals.
printf '\nCOMPOSE_PROJECT_NAME=ft48-smoke-%s\n' "$(date +%s)" >> .env
make up
```

Wait for Alembic migration logs followed by Uvicorn's startup message.
Caddy uses its own local CA for this isolated Compose project. Export the
certificate using the instructions in "Trust local HTTPS" above, from this
checkout, then run:

```bash
curl --cacert .scratch/caddy-root.crt --fail-with-body https://localhost/
curl --cacert .scratch/caddy-root.crt --fail-with-body -i https://localhost/api/v1/auth/register \
  -H 'Content-Type: application/json' \
  -d '{"email":"deployment-smoke@example.com","password":"smoke-password-48","display_name":"Deployment smoke"}'
```

Registration must return HTTP 201; save the returned user ID. Run `make down`
and then `make up` again, keeping the same `.env` and volumes. Once ready:

```bash
curl --cacert .scratch/caddy-root.crt --fail-with-body -i https://localhost/api/v1/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"deployment-smoke@example.com","password":"smoke-password-48"}'
```

Login must return HTTP 200 with the same user ID and display name, proving the
account and profile survived. Stop the disposable stack with `make down`.
Do not remove the normal project's volumes.

## Public API

External clients use `Authorization: Bearer <key>` over HTTPS at
`/api/public/v1`. A signed-in browser or session client creates a key with
`POST /api/v1/api-keys` (`{"label":"my script"}`), lists metadata with
`GET /api/v1/api-keys`, and revokes one with
`DELETE /api/v1/api-keys/{key_id}`. The raw key is returned **once** at
creation; PostgreSQL stores only its SHA-256 hash. Keep the key private.

| Method | Public path | Use |
| --- | --- | --- |
| GET | `/profiles` | Paginated profile directory |
| GET | `/profiles/me` | Own profile |
| GET | `/profiles/{user_id}` | Another visible profile |
| GET | `/search/songs` | Filtered, paginated catalog search |
| GET | `/profiles/me/top10` | Own ranked list |
| POST | `/profiles/me/top10` | Add an existing catalog `song_id` at rank 1–10 |
| PUT | `/profiles/me/top10/{top10_id}` | Change an entry's rank |
| DELETE | `/profiles/me/top10/{top10_id}` | Remove an entry |
| GET | `/profiles/{user_id}/top10` | A visible user's ranked list |

For example, after logging in and saving the session cookie locally, create
one key and copy the returned `key` value to a private shell variable:

```bash
curl --cacert .scratch/caddy-root.crt -b .cookies \
  -H 'Content-Type: application/json' \
  -d '{"label":"my script"}' \
  https://localhost/api/v1/api-keys

# Set API_KEY privately to the key returned above; do not commit or log it.
curl --cacert .scratch/caddy-root.crt \
  -H "Authorization: Bearer $API_KEY" \
  'https://localhost/api/public/v1/search/songs?q=demo&page=1'
curl --cacert .scratch/caddy-root.crt \
  -H "Authorization: Bearer $API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"song_id":42,"rank":1}' \
  https://localhost/api/public/v1/profiles/me/top10
```

The `song_id` must already exist in the catalog; inline song creation is not
accepted on the Public API. Responses respect blocks, deleted accounts and
Top 10 visibility. The in-memory per-user limit is 60 requests per minute;
exceeding it returns `429` with `Retry-After`. Interactive docs are at
`https://localhost/api/public/v1/docs` and `/api/public/v1/redoc`; the root
`/docs` and `/redoc` are disabled. See the
[backend API guide](backend/DEVELOPMENT.md#public-api) for key management and
more examples.

## Resources

- [42 subject](docs/subject.md) and [peer correction sheet](docs/correction_sheet.md).
- [React](https://react.dev/), [Vite](https://vite.dev/guide/),
  [TypeScript](https://www.typescriptlang.org/docs/handbook/intro.html),
  [Tailwind CSS](https://tailwindcss.com/docs/installation/using-vite) and
  [FastAPI](https://fastapi.tiangolo.com/) documentation.
- [PostgreSQL 17](https://www.postgresql.org/docs/17/),
  [SQLAlchemy 2](https://docs.sqlalchemy.org/en/20/),
  [Alembic](https://alembic.sqlalchemy.org/en/latest/),
  [Docker Compose](https://docs.docker.com/compose/),
  [Caddy](https://caddyserver.com/docs/),
  [Prometheus](https://prometheus.io/docs/) and
  [Grafana](https://grafana.com/docs/grafana/latest/) documentation.
- Project-specific [real-time contract](docs/realtime.md),
  [search guide](docs/advanced-search.md),
  [privacy operations](docs/privacy-operations.md),
  [messaging contract](docs/private-messaging.md) and
  [monitoring guide](monitoring/README.md).
- Authentication: [42 API documentation](https://api.intra.42.fr/apidoc),
  [RFC 6749 – OAuth 2.0](https://datatracker.ietf.org/doc/html/rfc6749),
  [OWASP Password Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)
  and [MDN Set-Cookie](https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Set-Cookie).

These are references for understanding and maintaining the implementation.
The team should confirm any further articles or tutorials it used.

### AI Usage

OpenAI Codex assisted with drafting this README by comparing the subject,
correction sheet, Git history, merged code and acceptance records, then
organizing the verified facts and identifying unresolved claims. The author
reviewed the generated text against those sources and checked the final diff.

André used Claude Code (Anthropic) to write tests first and then the
implementation for his tickets, to review teammates' pull requests and run
their tests, to draft documentation, code comments and pull request text, and
to explain code he was learning. He approved every change before it was used.
He checked the output by running the full backend test suite before each
push, by answering explain-back quizzes on the code he merged, and through a
teammate's review on every pull request.

The [team contributing rules](docs/CONTRIBUTING.md) also mention reviewing
possible issues flagged by a contributor's AI. **Team confirmation required:**
name any other tools actually used, the tasks and project parts each assisted,
and how each teammate checked the output. This README does not attribute
unverified AI use to a teammate.

## Evaluation status

The recorded [mandatory/two-user acceptance](docs/final-issues-50-51-52-acceptance.md),
[profile/avatar acceptance](docs/issue53-89-acceptance.md),
[frontend compliance audit](docs/issue49-frontend-compliance.md),
[privacy evidence](docs/privacy-acceptance.md), and
[monitoring evidence](monitoring/acceptance-evidence.md) cover specific tested
revisions. PR #119 records focused Public API tests, including key management,
rate limiting and route authorization. They support implementation claims but
are not an official module score for the fetched `main` commit `9008a9d`.

Before evaluation, the team still needs a single integrated deployment and
browser rehearsal on the final revision. In particular, the prior Top 10
acceptance could not exercise live Spotify because the available credentials
returned `invalid_client`; the earlier editor loading race has since been
addressed in merged code. The team should verify live Spotify with valid local
credentials, a final button-initiated 42 OAuth round trip, version 7 privacy export, Public API
key issuance/use/revocation, HTTPS certificate trust, clean Chrome console,
desktop/mobile layouts, and each claimed module with all four members present.
No official evaluation result is asserted here.

## Notes

The subject and correction sheet PDFs are kept in the repository root for reference.

