*This project has been created as part of the 42 curriculum by jomunoz, vibarre, andcarva, pbongiov.*

# MyPlaylist

## Description

MyPlaylist is a social music application where members rank their favourite
songs in a Top 10, discover music through Spotify and a searchable saved
catalog, and connect through profiles, friendships, online presence, private
chat, comments, reactions and notifications. Members can edit their profile and
avatar, control Top 10 visibility, sign in with a password or 42 OAuth, export
their data and confirm account deletion. An API-key-protected Public API lets
external clients browse permitted data and manage their owner's Top 10.
Its goal is to make personal music lists a way to discover music through other
people.

The project combines a React frontend, FastAPI backend and PostgreSQL database
behind Caddy HTTPS/WSS. Privacy Policy and Terms of Service pages are available
in the application. The 42 subject requires at least 14 validated module points;
the module list below is a candidate claim, not an official result.

## Team Information

| Member (42 login) | Assigned roles and responsibilities | Verified development area |
| --- | --- | --- |
| João Muñoz (`jomunoz`) | Product Owner: product direction, backlog and acceptance; Project Manager / Scrum Master: coordination, progress and blockers; Developer | WebSockets, operations, privacy, search, messaging backend and acceptance documentation |
| André Lencart (`andcarva`) | Technical Lead / Architect: architecture, technical decisions, quality and critical reviews; Developer | Database, migrations, authentication, profiles and social rules |
| Victor (`vibarre`) | Developer: implementation, tests, reviews and documentation | Backend API, songs, Top 10 and Public API |
| Pedro Louzada (`pbongiov`) | Developer: implementation, tests, reviews and documentation | React interface, authentication, friends, chat, avatars and notifications |

## Project Management

GitHub Issues allocate work, priorities and progress. Contributors use feature
branches, pull requests, peer review and rebase merges under the [team
rules](docs/CONTRIBUTING.md). WhatsApp is the primary communication channel;
meetings are arranged whenever coordination or technical discussion is
necessary. Acceptance findings are recorded in `docs/` and linked below.

## Technical Stack

| Area | Technology and version | Reason |
| --- | --- | --- |
| Frontend | React 19, TypeScript 6, Vite 8; Node 22 image | Typed, component-based interface and fast local builds. |
| Styling | Tailwind CSS 4 through `@tailwindcss/vite`, plus project CSS | Reusable layout utilities with the established theme and component styles; see the [styling audit](docs/issue49-frontend-compliance.md). |
| Backend | Python 3.14 image, FastAPI, Uvicorn | Validated REST routes and ASGI WebSocket support. Python packages in `backend/requirements.txt` are unpinned. |
| Persistence | PostgreSQL 17, SQLAlchemy 2, Alembic | Relational constraints for accounts, ranked lists and social links; typed ORM models and versioned migrations. |
| Edge and deployment | Caddy 2, Docker Compose, Make | One HTTPS/WSS browser origin and a single-command local stack. |
| Monitoring | Prometheus 3.7.3, Grafana 12.2.1 | Scraped metrics, provisioned dashboards, alerting and protected local access. |

Frontend version ranges are in `frontend/package.json` and resolved by its
lockfile; image tags are in the Dockerfiles and Compose file. See the
[architecture and database diagrams](docs/architecture.md) for traffic flow,
storage and migration details.

## Database Schema

PostgreSQL stores the following 15 tables through SQLAlchemy models in
`backend/app/db/models.py`. IDs and foreign keys use `BIGINT`, text uses
`VARCHAR`, timestamps use `TIMESTAMPTZ`, flags use `BOOLEAN`, ranks/counts use
`INTEGER`, and avatar bytes use `BYTEA`. The [full ER diagram and
rules](docs/architecture.md#database-schema) show all relationships, constraints
and deletion behavior.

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

| Table | Key fields and types | Relationship or rule |
| --- | --- | --- |
| `users` | `id BIGINT` PK; `email VARCHAR` unique; `password_hash VARCHAR`; `failed_login_count INTEGER`; `locked_until`, `deleted_at TIMESTAMPTZ` | Parent account; confirmed deletion removes its row. |
| `profiles` | `id`, `user_id BIGINT`; `display_name`, `avatar_url`, `bio VARCHAR`; `is_top10_public BOOLEAN` | One profile per user; `user_id` is unique. |
| `sessions` | `id`, `user_id BIGINT`; `token_hash VARCHAR` unique; `expires_at TIMESTAMPTZ` | Many sessions per user; only the cookie token's hash is stored. |
| `songs` | `id BIGINT`; `provider`, `provider_id`, `title`, `artist`, `album`, `cover_url VARCHAR`; `duration_ms INTEGER` | Unique `(provider, provider_id)`; a ranked song is protected from deletion. |
| `top10_entries` | `id`, `user_id`, `song_id BIGINT`; `rank INTEGER` | Links user and song; rank 1–10, unique rank and song per user. |
| `friendships` | `id`, `requester_id`, `addressee_id BIGINT`; `status VARCHAR` | One unordered user pair; pending, accepted or declined. |
| `blocks` | `blocker_id`, `blocked_id BIGINT` | Composite primary key; self-blocking forbidden. |
| `top10_comments` | `id`, `top10_owner_id`, `author_id BIGINT`; `body VARCHAR` | Owner and author refer to users; blank body forbidden. |
| `top10_reactions` | `id`, `top10_owner_id`, `author_id BIGINT`; `reaction VARCHAR` | One like/dislike per author and Top 10; no self-reaction. |
| `notifications` | `id`, `recipient_id`, `actor_id BIGINT`; `event_type`, `event_key`, `message VARCHAR`; `read_at TIMESTAMPTZ` | Recipient-scoped events; unique `(recipient_id, event_key)`. |
| `messages` | `id`, `sender_id`, `recipient_id BIGINT`; `body VARCHAR(1000)`; `created_at TIMESTAMPTZ` | Private two-user history; self-message forbidden. |
| `avatars` | `user_id BIGINT` PK; `data BYTEA`; `updated_at TIMESTAMPTZ` | At most one normalized 256×256 WebP per user. |
| `oauth_accounts` | `provider`, `provider_id VARCHAR` composite PK; `user_id BIGINT` | Links a 42 identity to one local user; no provider token stored. |
| `api_keys` | `id`, `user_id BIGINT`; `key_hash`, `label VARCHAR`; `last_used_at`, `revoked_at TIMESTAMPTZ` | Revocable Public API keys; only the SHA-256 hash is stored. |
| `privacy_deletion_requests` | `user_id BIGINT` PK; `token_hash VARCHAR(64)`; `requested_at`, `expires_at TIMESTAMPTZ` | Latest emailed deletion challenge per user; raw token is not stored. |

The authenticated GDPR export is **format version 7**. It includes the
requester's account and profile, optional Base64 WebP avatar, deletion-request
timestamps, Top 10 and song identity, friendships, outbound blocks, authored
comments, reactions, received notifications, sent/received messages, linked 42
identities and API-key metadata. Passwords, session tokens, raw API keys, key
hashes and deletion challenges are excluded. See the [privacy
evidence](docs/privacy-acceptance.md).

## Features List

| Implemented feature | What it does | Contributor(s) |
| --- | --- | --- |
| Account access and settings | Registration, Argon2 login, secure sessions, 42 OAuth, credential changes and session revocation. | André backend; Pedro frontend; João browser compliance |
| Profiles and avatars | Edit profile/visibility; upload, replace and remove avatars with default and block protection. | André backend; Pedro UI; João settings acceptance |
| Ranked Top 10 | Add from catalog or Spotify, reorder/remove, preserve song identity and control visibility. | Victor backend; Pedro search/list UI; João loading and interaction UI |
| Friends and presence | Find people, request/accept/remove friends, block users and show online status. | André social rules; Pedro UI; João WebSocket transport |
| Private chat | Friends-only persistent messages, pagination and live refresh. | João backend and initial UI; Pedro chat improvements |
| Comments and reactions | Create/edit/delete comments and like/dislike other users' lists. | Victor backend; João UI; André social validation |
| Notifications | Persist and display friend, comment, reaction and message events with read state. | João backend events and transport; Pedro notification center |
| Song discovery | Spotify search and saved-catalog filters, sorting and pagination. | Victor Spotify/catalog identity; João advanced search; Pedro UI |
| Privacy and legal pages | Version 7 export, emailed deletion challenge, confirmed deletion, Privacy Policy and Terms. | João privacy/legal; André OAuth/avatar models; Pedro UI; Victor API-key export data |
| Public API | Hashed/revocable keys, per-user rate limit, profile/song/Top 10 routes and filtered docs. | Victor |
| Deployment and monitoring | Compose/Caddy HTTPS/WSS, migrations, Prometheus dashboard and Grafana alert. | João |

## Modules

Major modules are worth 2 points and Minor modules 1 point. These **16
implemented candidate points** are not an official score. Each module must work
during evaluation. The original worksheet's 1-point complete notification module
is excluded: existing events do not cover every creation, update and deletion
action required by the subject. The 2-point Public API was added after the
original plan.

| Chosen module | Type | Points | Implementation and reason | Contributor(s) |
| --- | --- | ---: | --- | --- |
| Frontend and backend frameworks | Major | 2 | React components and FastAPI routes give the interactive UI and validated API a maintainable structure. | Pedro frontend; Victor, André and João backend |
| Real-time features | Major | 2 | WebSocket presence and targeted cross-client refresh keep social state current; connection and disconnect handling avoid stale online status. | João transport; Pedro client |
| User interaction | Major | 2 | Profiles, friend requests/lists and two-way persistent chat make music lists a shared experience. | André profiles/friends; João messaging backend/initial UI; Pedro UI/chat |
| Standard user management | Major | 2 | Profile editing, default/uploaded avatars, friends and online status let members manage their identity and connections. | André backend; Pedro UI; João presence/settings checks |
| Secured Public API | Major | 2 | Revocable keys, rate limiting, documentation and GET/POST/PUT/DELETE routes enable controlled external clients. | Victor |
| Prometheus and Grafana | Major | 2 | Collected metrics, a dashboard, alert and protected Grafana access make service failures visible. | João |
| ORM | Minor | 1 | SQLAlchemy models and Alembic migrations keep relational writes and schema changes consistent. | André |
| Advanced search | Minor | 1 | Saved-song filters, sorting and pagination make a growing catalog usable without provider access. | João backend; Pedro UI; Victor catalog identity |
| OAuth 2.0 | Minor | 1 | 42 authorization, callback, account linking and login UI offer a remote sign-in path without storing provider tokens. | André backend; Pedro UI |
| GDPR compliance features | Minor | 1 | Readable export, confirmation emails and confirmed account deletion give users access to and control over their data. | João privacy; André OAuth/avatar data; Victor API-key metadata |

Earlier [two-user acceptance](docs/final-issues-50-51-52-acceptance.md),
[profile/avatar acceptance](docs/issue53-89-acceptance.md), [privacy
acceptance](docs/privacy-acceptance.md) and [monitoring
acceptance](monitoring/acceptance-evidence.md) record their tested revisions.

## Individual Contributions

| Member | Repository-supported work | Technical challenge and resolution |
| --- | --- | --- |
| João | WebSocket presence and lifecycle, HTTPS/Compose, monitoring, privacy export/deletion, advanced search, sensitive-log redaction, messaging backend/initial UI, Tailwind compliance and acceptance documents. | OAuth query values appeared in access logs; [PR #86](https://github.com/jomunoz42/ft_transcendence/pull/86) redacted Uvicorn/Caddy records and added real-process checks. |
| André | PostgreSQL schema, SQLAlchemy/Alembic, Argon2/session security, settings and lockout, 42 OAuth backend, friendship/blocking rules, profile/avatar backend and integration tests. | Concurrent requests needed row locks; a unique unordered-pair index prevented duplicate friendships; parallel wrong-password tests verified lockout. These are André's confirmed challenges. |
| Victor | Backend API, songs and Top 10, Spotify search, catalog identity corrections and Public API. | The merged [catalog fix](https://github.com/jomunoz42/ft_transcendence/issues/102) prevents adding an existing song as a duplicate row; this is a repository-observed issue, not a personal account. |
| Pedro | React interface, authentication, friends, notifications, chat, Top 10/search UI and avatar controls. | [PR #118](https://github.com/jomunoz42/ft_transcendence/pull/118) removed protected avatar URLs from blocked users' views and refreshed directory state; this is a repository-observed issue, not a personal account. |

## Instructions

### Prerequisites and environment

Install Docker with Compose (v2 plugin or supported standalone v1.29) and Make.
Allow Docker to pull the image versions listed above. Caddy publishes host ports
8080 and 8443 by default for rootless Docker; set `HTTP_PORT=80` and
`HTTPS_PORT=443` in `.env` only where privileged ports are available.
PostgreSQL, Prometheus and Grafana publish on loopback ports
5432, 9090 and 3000 by default. Host Python and Node are unnecessary.

```bash
cp .env.example .env
```

Set private `POSTGRES_PASSWORD` and matching `DATABASE_URL` credentials (host
`postgres`), `GRAFANA_ADMIN_PASSWORD`, and `PRIVACY_TOKEN_SECRET` of at least 32
random bytes. Set exact HTTPS `WEBSOCKET_ALLOWED_ORIGINS`. Confirmation
emails go to the bundled Mailpit by default; open `http://127.0.0.1:8025` to
read them (including the account-deletion token). See [privacy
operations](docs/privacy-operations.md) for email configuration. Live Spotify search
needs `SPOTIFY_CLIENT_ID` and `SPOTIFY_CLIENT_SECRET`; 42 login needs
`FT42_CLIENT_ID`, `FT42_CLIENT_SECRET`, a registered HTTPS `FT42_REDIRECT_URI`,
and `FRONTEND_URL`. Keep `.env` ignored by Git and replace all template secrets.

### Run and stop

```bash
make up
```

`make up` builds the services, waits for healthy PostgreSQL and applies Alembic
migrations before serving. Caddy redirects HTTP to HTTPS and forwards
API/WebSocket traffic; backend and Vite ports are internal. Use `make logs`,
`make status`, `make test` and `make migrate` as needed. [Deployment and
operations](docs/deployment.md) has the full HTTPS trust, log-privacy and
disposable fresh-deployment procedures.

Open `https://myplaylist.localhost:8443` after trusting the local Caddy CA.
`https://localhost:8443` and `https://127.0.0.1:8443` remain available.
See the [rootless Docker settings](docs/deployment.md#rootless-docker-on-school-computers)
and [Firefox trust steps](docs/deployment.md#trust-local-https-once-per-machinebrowser).
To stop the stack:

```bash
make down
```

### Trust local HTTPS (once per machine/browser)

After `make up`, export the **public** Caddy CA certificate and trust it in the
browser or host trust store; never export the CA private key. The exact commands
and verification checks are in the [deployment
guide](docs/deployment.md#trust-local-https-once-per-machinebrowser).

### Fresh-deployment smoke test

Use a separate checkout and unique Compose project to verify registration and
persistence after restart. Follow the [isolated smoke
procedure](docs/deployment.md#fresh-deployment-smoke-test); do not reset the
normal project's volumes.

## Public API

Session-authenticated users create and list keys with `POST` and `GET` on
`/api/v1/api-keys`, then revoke with `DELETE /api/v1/api-keys/{key_id}`.
The raw key is returned once and only its SHA-256 hash is stored. External
clients send `Authorization: Bearer <key>` over HTTPS to `/api/public/v1`.
The per-user in-memory limit is 60 requests per minute (429 with `Retry-After`
when exceeded).

| Method | Public endpoint | Purpose |
| --- | --- | --- |
| GET | `/profiles`, `/profiles/me`, `/profiles/{user_id}` | Paginated directory and permitted profiles |
| GET | `/search/songs` | Filtered, paginated catalog search |
| GET | `/profiles/me/top10`, `/profiles/{user_id}/top10` | Own or permitted ranked list |
| POST | `/profiles/me/top10` | Add an existing `song_id` at rank 1–10 |
| PUT | `/profiles/me/top10/{top10_id}` | Change rank |
| DELETE | `/profiles/me/top10/{top10_id}` | Remove entry |

Interactive public-only documentation is at `/api/public/v1/docs` and
`/api/public/v1/redoc`; root `/docs` and `/redoc` are disabled. The [backend
Public API guide](backend/DEVELOPMENT.md#public-api) gives curl examples, key
management and access rules.

For example, after creating a key through the authenticated route, search the
saved catalog using the trusted local CA:

```bash
curl --cacert .scratch/caddy-root.crt \
  -H 'Authorization: Bearer <key>' \
  'https://myplaylist.localhost:8443/api/public/v1/search/songs?q=queen&page=1&page_size=20'
```

The search returns existing catalog song IDs; the API does not call Spotify for
this request. A POST to `/profiles/me/top10` accepts an existing `song_id` and a
rank from 1 to 10. Blocked profiles return 404; private Top 10 lists are
restricted to their owner and friends.

## Resources

- Official 42 subject and correction sheet, supplied separately for evaluation.
- [React](https://react.dev/), [Vite](https://vite.dev/guide/), [TypeScript](https://www.typescriptlang.org/docs/handbook/intro.html), [Tailwind CSS](https://tailwindcss.com/docs/installation/using-vite) and [FastAPI](https://fastapi.tiangolo.com/) documentation.
- [PostgreSQL 17](https://www.postgresql.org/docs/17/), [SQLAlchemy 2](https://docs.sqlalchemy.org/en/20/), [Alembic](https://alembic.sqlalchemy.org/en/latest/) and [Docker Compose](https://docs.docker.com/compose/) documentation.
- [Caddy](https://caddyserver.com/docs/), [Prometheus](https://prometheus.io/docs/) and [Grafana](https://grafana.com/docs/grafana/latest/) documentation.
- Authentication references confirmed by André: [42 API](https://api.intra.42.fr/apidoc), [OAuth 2.0 RFC 6749](https://datatracker.ietf.org/doc/html/rfc6749), [OWASP Password Storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) and [MDN Set-Cookie](https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Set-Cookie).
- Project-specific [architecture](docs/architecture.md), [deployment](docs/deployment.md), [real-time contract](docs/realtime.md), [search guide](docs/advanced-search.md), [privacy operations](docs/privacy-operations.md) and [messaging contract](docs/private-messaging.md).

### AI Usage

André confirmed that Claude Code (Anthropic) assisted with test-first database,
authentication and social backend work, pull request reviews, documentation
drafts and code explanations. He approved changes before use and checked them
with backend tests and teammate review.

João-authored pull requests document OpenAI Codex assistance with implementation
and debugging, test/check runs and documentation, including the [HTTPS
work](https://github.com/jomunoz42/ft_transcendence/pull/62), [frontend
compliance](https://github.com/jomunoz42/ft_transcendence/pull/116) and [Top 10
interactions](https://github.com/jomunoz42/ft_transcendence/pull/117). Codex
also helped draft this README by checking requirements, merged code, history and
acceptance evidence. The [team review rules](docs/CONTRIBUTING.md) explicitly
allow AI-flagged issues to be raised in human PR reviews. No specific AI use is
attributed to Victor or Pedro without their confirmation.
