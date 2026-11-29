# Private messaging validation (#92)

Validated on 2026-11-29 against main `d024e85e5f9a0b3d20a0ddd765f3f3735f26043e`
(includes merged #85 and #94). See the [frontend contract](private-messaging.md).

## Isolation and reproducibility

Implementation worktree: `/home/jomunoz/ft_backend_private_messaging`, branch
`feat/backend-private-messaging`. Original checkout and existing acceptance stacks
were left unchanged. Disposable baseline and integration worktrees were created
under `/tmp`, with assignment-only Docker names prefixed `ft92-`.

PostgreSQL **17.11**, Python **3.14.10**, FastAPI **0.165.0**, SQLAlchemy **2.1.9**,
psycopg2-binary **2.9.13**, pytest **9.2.0**, Uvicorn **0.54.0**. Baseline and feature
used the same existing backend dependency image, read-only source mounts, separate
fresh databases, the same migrations and the same offline legacy fixture seed.
Only the sample Victor/Luna records needed by `test_backend.py` were seeded;
these were synthetic copies in the disposable database, not real accounts.
No Spotify or OAuth provider credentials were loaded. PostgreSQL had no published
host port and was reachable only on the assignment's isolated Docker network.

Run the committed regression from `backend/` with the project dependencies and
an identically initialized disposable PostgreSQL database:

```sh
alembic upgrade head
pytest -q -p no:cacheprovider
pytest -q -p no:cacheprovider tests/test_messaging_routes.py tests/test_messaging_realtime.py tests/test_messaging_concurrency.py
alembic heads
alembic current
alembic check
```

The legacy full suite requires its Victor/Luna seed; running `app.sample` blindly
also invokes live Spotify. Validation instead used an offline seed matching the
legacy test's password, display-name, bio and accepted-friendship expectations.
The new messaging tests create their own records and do not require that seed.
They use real PostgreSQL, actual serialized HTTP responses, isolated committed
schemas for concurrency/WebSockets and existing ASGI transport fixtures.

## Regression results

- Unchanged main backend: **869 passed, 1 failed, 0 skipped**.
- Final feature backend on a fresh equivalent database: **978 passed, 1 failed, 0 skipped**.
- Final focused messaging suite: **109 passed** (90 API/security/GDPR, 10 WebSocket,
  9 independent-transaction concurrency cases).
- Baseline and feature frontend: **58 tests passed each**; `npm run typecheck`,
  `npm run lint`, and `npm run build` all exited 0. Both lint runs reported the
  same existing `react(set-state-in-effect)` warning at
  `src/hooks/useNotifications.ts:36`.
- The full backend runs include the existing friendship/blocking, authentication,
  sessions, WebSockets, privacy export/deletion, database constraints and
  Prometheus monitoring tests; no existing expectations were weakened.
- `git diff --check` passed.

The only full-suite failure is identical on baseline, feature and integration:
`tests/test_backend.py::test_backend_authorized[req21-exp21]` raises
`KeyError: 'SPOTIFY_CLIENT_ID'` in the legacy live Spotify search. It was not hidden,
deselected, converted to an expected failure, or changed by this branch.
The backend also reports an existing Starlette/httpx deprecation warning.

## Database and transaction review

No migration or model change. Fresh migration passed at single head
`5b7b1c7e545c`; a separate database migrated using unchanged main and then upgraded
using feature code also passed. `alembic check` found no new upgrade operations
on both fresh-feature and upgraded databases. Existing constraints, message
indexes and GDPR cascades are unchanged.

Reviewed authorization predicates for every query: history and cursor lookup are
anchored to both the authenticated user and peer; conversation ranking starts
only from messages involving the authenticated user. An arbitrary message cursor
cannot reveal whether another conversation exists. Participant serializers omit
email, credentials and internal session fields. Empty, self, missing, deleted,
blocked and nonfriend cases have explicit tests.

Sending locks live users in ascending ID order with SHARE locks, then the accepted
friendship with UPDATE, and checks blocks again after waiting. This coordinates
with existing block/remove and account-erasure transactions. Concurrent tests
exercise both directions, eight simultaneous sends, friendship removal, blocking,
and confirmed sender/recipient deletion. Messages are flushed, response fields
materialized, and committed before the content-free invalidation is attempted.
A self-review correction removed a possible expired-ORM-attribute lookup after
commit by using the already-materialized response IDs for notification.

Injected flush/commit/read failures and an actual PostgreSQL constraint failure
produce a sanitized 503 and no successful-message event. Database errors and
transport exceptions log fixed diagnostics without exception details; malformed
request errors do not echo input. The runtime log audit found none of the synthetic
message-body markers, known session tokens or test password in 107 backend log
lines or 29 Caddy log lines. #86's broader query-string/header protection remains
an independent security change; this branch does not duplicate it.

## Live HTTPS/WSS acceptance

Used actual Uvicorn, PostgreSQL, Caddy with a trusted disposable internal CA, and
Mailpit on the isolated network. Four disposable users registered through the API,
logged in independently using Secure cookies, and formed two independent pairs.
No dependency overrides or mocked persistence were used for this runtime check.

Sanitized pass evidence:

```text
PASS four registered synthetic users with independent secure-cookie sessions
PASS WSS event reaches both recipient login sessions without content or identifiers
PASS unrelated connected user receives no private event
PASS two-way authoritative REST history (both directions)
PASS third user cannot select the Alice/Bob pair
PASS foreign message cursor rejected
PASS logout closes its WSS session
PASS independent recipient login remains subscribed
PASS history survives backend restart and fresh authentication (both directions)
PASS reconnected socket recovers through REST
PASS both-direction blocking and list visibility
PASS unblocking retains history but does not restore sending
PASS GDPR export includes sent/received messages and excludes unrelated history
PASS unconfirmed deletion preserves messages
PASS confirmed deletion closes idle WSS session through existing validation
PASS confirmed deletion removes affected conversations
PASS unrelated user, session and conversation remain intact (both directions)
```

The acceptance harness initially reached the backend before restart readiness
and did not normalize SMTP CRLF. It was rerun after readiness and corrected to
normalize line endings before extracting the local confirmation token. These
were harness issues, not application changes. Completion used the existing
challenge during its cooldown. No real mail was sent; no real user data or the existing OAuth
acceptance user 74 was accessed. Only assignment-created resources were cleaned up.

## Pending PR compatibility

A disposable overlay combined messaging with:

| PR | Tested head | Result |
| --- | --- | --- |
| #65, 42 OAuth | `7b3c8f4eb23cfaacc7a7c74344cee8ce813588a4` | Messaging uses OAuth-created sessions without requiring a password |
| #86, sensitive logging | `1eec72c725c5db5df94408a8e2d7186e20bba154` | Existing HTTP/WebSocket redaction tests pass alongside messaging |
| #87, avatar export | `a7a9f0c9395fded8c4f11429d07821f10f668ace` | Export retains exact normalized avatar bytes, OAuth identity and messages |

The overlay full backend run: **1028 passed, 1 failed, 1 skipped**. The failure is
only the same Spotify case. The skip is #86's Docker-dependent Caddy test inside
the backend image, which has no Docker CLI; that exact test and Caddyfile were
then run separately with Docker and **1 passed**. The overlay includes the initial
107 messaging cases plus a dedicated combined OAuth/avatar/messaging test.

#65 and #87 conflicted only in model imports in `app/privacy.py` and
`tests/test_privacy_export.py`; both `OAuthAccount` and `Avatar` were retained
inside the overlay. Their assertions were preserved. Export format version 4,
requester-only avatar/OAuth data, sent/received message export, confirmation-only
email and account-deletion cascades passed together. The overlay's migration
chain adds #65's `3c7f0a9b2d41` after main; messaging adds no revision.
No overlay reconciliation or unrelated PR code is part of this branch.
#95 and #96 were inspected for integration context and were not changed.

## Handoff and remaining checks

Pedro should implement #93 against `private-messaging.md`: cookie authentication,
three REST endpoints, the existing `/ws` event `messages_changed`, cursor paging,
plain-text rendering and REST recovery after reconnect/focus. A send succeeds on
HTTP 201, not on an event. After unfriend, preserve history with sending disabled;
after block/deletion, discard hidden conversations. Do not blindly retry ambiguous
POST failures because this minimal API has no idempotency key.

Keep one backend worker. Events are best effort and contain no message payload;
there is no outbox/replay. The conversation listing computes previews from the
requester's message history rather than adding a conversation cache/table.
Reviewers should assess the documented contract before Pedro integrates it.
A two-browser frontend demonstration and its accessibility/loading/error tests
remain part of #93; #52 must stay open until the whole interaction module works.
Live 42 provider authorization was not repeated: synthetic provider replies in
the isolated overlay exercised actual callback/session/messaging/privacy logic.
