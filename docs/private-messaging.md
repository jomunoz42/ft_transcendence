# Private messaging contract (#92 / #93)

## Audit and decisions

Latest main already has a `Message` model, a VARCHAR(1000) body, nonblank and
non-self checks, two indexes, and cascading sender/recipient foreign keys.
GDPR already exports both directions and confirmed deletion cascades messages.
There are no messaging routes or events. No schema or export-format change is
needed; Alembic stays at `5b7b1c7e545c`.

The [recorded team agreement](https://github.com/jomunoz42/ft_transcendence/issues/52#issuecomment-7135186135)
requires accepted friends for new messages, 1000 characters maximum, history
retained after unfriending, and the existing `/ws` transport. Blocked pairs and
soft-deleted peers are hidden from normal chat reads. GDPR exports retain their
existing participant-scoped behavior, including blocked history.

The existing transport revalidates each session before every outbound frame.
Use a content-free invalidation event, so a block/deletion racing delivery cannot
expose message content or a now-hidden participant identifier. REST is authoritative.
Database errors can include statement parameters and PostgreSQL row details;
messaging catches these at its HTTP boundary and logs only a fixed diagnostic.

The implementation reuses friendship row locks for sending versus block/remove,
and locks live users in ID order before the friendship to coordinate deletion.
It introduces no second connection system, model, notification rows or dependency.

## Authentication and identifiers

All endpoints below require the existing `myplaylist_session` Secure, HttpOnly,
SameSite=Lax login cookie over HTTPS. Use same-origin `fetch` (or
`credentials: 'include'` where applicable); never put credentials or bodies in
URLs. Anonymous, unknown, expired, revoked and deleted-account sessions get 401.
Responses, including errors, have `Cache-Control: no-store`.

A conversation is the authenticated user plus `participant.id` (the other user's
ID). There is no separate conversation table or public conversation ID. URL and
query parameters cannot select a different sender. IDs are positive PostgreSQL
BIGINT integers, at most `9223372036854775807`; message IDs are stable and may have
gaps. Participant fields are only `id`, `display_name`, `avatar_url`; no email.
`created_at` is a timezone-aware ISO 8601 UTC string, e.g.
`2026-11-29T18:00:00Z`. It records database transaction time, not a delivery receipt
or a promise of commit order between concurrent transactions.

## Endpoints

| Method | Path | Request | Success |
| --- | --- | --- | --- |
| POST | `/api/v1/messages/{user_id}` | JSON `{"body":"Hello"}` | 201, saved message |
| GET | `/api/v1/messages/{user_id}` | `limit`, optional `before_id` | 200, participant and history page |
| GET | `/api/v1/messages/conversations` | `limit`, optional `after_user_id` | 200, conversation page |

POST accepts **only** `body`. Unknown fields, including `sender_id`, are rejected.
The sender always comes from the authenticated session. The body must be a string;
leading/trailing Unicode whitespace is stripped, then it must contain 1–1000
Unicode code points. Embedded line breaks are allowed. Null bytes, invalid Unicode,
blank strings, non-string values, missing fields and malformed JSON are rejected.
For the frontend, count code points with `Array.from(body.trim()).length` (JavaScript
`.length` counts UTF-16 code units). The backend is the final validator.

HTML-like strings and SQL-like strings remain plain text. Render with React text
children or `textContent`, never HTML injection. The backend does not interpret
markup. No attachments, editing, group chat, typing indicators or read receipts.

Example POST `/api/v1/messages/22`, authenticated as user 11:

```json
{"body":"  Hello 🎵  "}
```

201:

```json
{
  "id": 101,
  "sender_id": 11,
  "recipient_id": 22,
  "body": "Hello 🎵",
  "created_at": "2026-11-29T18:00:00Z"
}
```

GET `/api/v1/messages/22?limit=50`:

```json
{
  "participant": {"id":22,"display_name":"Bob","avatar_url":"/api/v1/avatars/default"},
  "can_send": true,
  "messages": [
    {"id":102,"sender_id":22,"recipient_id":11,"body":"Hi!","created_at":"2026-11-29T18:01:00Z"},
    {"id":101,"sender_id":11,"recipient_id":22,"body":"Hello 🎵","created_at":"2026-11-29T18:00:00Z"}
  ],
  "next_before_id": null
}
```

Empty history (a live user with no messages is a valid empty conversation):

```json
{
  "participant": {"id":22,"display_name":"Bob","avatar_url":"/api/v1/avatars/default"},
  "can_send": true,
  "messages": [],
  "next_before_id": null
}
```

GET `/api/v1/messages/conversations?limit=50`:

```json
{
  "conversations": [
    {
      "participant": {"id":22,"display_name":"Bob","avatar_url":"/api/v1/avatars/default"},
      "can_send": true,
      "last_message": {"id":102,"sender_id":22,"recipient_id":11,"body":"Hi!","created_at":"2026-11-29T18:01:00Z"}
    }
  ],
  "next_after_user_id": null
}
```

An empty list is exactly `{"conversations":[],"next_after_user_id":null}`.
Only pairs with at least one persisted message appear. Open an empty conversation
from the existing friends UI using the friend's user ID.

## Ordering and pagination

Both GETs default to 50 results and accept `limit=1..100`; no offset pagination.

History is newest first by `(created_at DESC, id DESC)`. Reverse a page for a
chronological display. If `next_before_id` is non-null, pass it as `before_id` to
retrieve older messages, exclusively before that message's full ordering tuple.
Example: with `limit=1`, the history above returns message 102 and
`next_before_id: 102`; the next request with `before_id=102` returns message 101
and `next_before_id: null`. Equal timestamps are broken by ID. Newer arrivals do
not shift already traversed pages. Cursors from other pairs and missing/deleted
cursors return the same 404; restart from the first page after a missing cursor.

Conversations are ordered by **participant ID ascending**, deliberately stable
when activity changes. `next_after_user_id` identifies the last returned
participant; pass it as `after_user_id` to continue. It is an exclusive numeric
boundary, so it remains usable if that participant is deleted or blocked. The
last message preview still reflects newest `(created_at,id)` within each pair.
The frontend may sort already-loaded summaries by activity for display, but must
retain the server cursor. Concurrent changes are not a frozen database snapshot:
refresh the first page after reconnect or invalidation, and discard stale pages
when permissions or account identity change.

## Friendship, blocking, errors and deletion

Sending requires an **accepted** friendship in either direction. Pending,
declined and removed friendships cannot send. Unfriending preserves readable
history and returns `can_send:false`. Reading an empty conversation with a live
nonfriend also returns `can_send:false`; this does not grant access to any other
pair. `can_send` is a hint at read time; always handle POST rejection after a race.

Either-direction blocking prevents sending and hides the conversation from the
list. Direct history/send follows the existing social API: your own block gives
409 `unblock first`; a block by the peer gives the same 404 as a missing peer.
Unblocking does not restore the deleted friendship; history becomes readable,
but a new accepted friendship is required to send again.

| HTTP | JSON `detail` | Meaning |
| --- | --- | --- |
| 401 | `Not logged in` | No currently valid session |
| 403 | `Not friend` | New message requires accepted friendship |
| 404 | `Not found` | Missing/deleted peer, inbound block, or unavailable history cursor |
| 409 | `unblock first` | Requester blocked the peer |
| 422 | `Cannot act on yourself` | Self-conversation/send |
| 422 | `Invalid messaging request` | Invalid path/query/body, unknown body fields or malformed JSON |
| 503 | `Messaging temporarily unavailable` | Database failure; no successful-message event |

For example, an invalid message returns
`{"detail":"Invalid messaging request"}` without echoing its input. Do not parse
private database errors; they are never returned. Unsupported HTTP methods use
the application's usual 405 response.

GDPR export remains `/api/v1/privacy/export`: it includes messages sent and
received by the authenticated user, including retained blocked/unfriended
history, and excludes unrelated pairs. This branch keeps format version 3;
#87 adds version 4 with avatars, and #65 adds OAuth identities independently.
A deletion request alone changes no history. Confirmed account deletion removes
all messages involving that account through existing foreign-key cascades,
revokes its sessions and leaves unrelated conversations intact. Soft-deleted
peers are hidden until their eventual purge. OAuth users use the same session
and messaging rules; messaging never checks for a password hash.

## WebSocket and recovery

Reuse the existing authenticated `wss://<same-origin>/ws`, its Origin allowlist,
initial `presence_snapshot`, presence events and notification events. Client
frames are ignored; send messages through POST only. After successful commit,
the server attempts this event on **every local session of both participants**:

```json
{"type":"messages_changed","data":{}}
```

It is an invalidation hint, not a message, receipt or durable event. There is no
participant ID, message ID, body, email or token in it. Coalesce repeated events,
refresh the conversations list and the currently open history via REST, and merge
by message ID. Never mark a send successful just because an event arrived; use
the POST's 201 response. A failed database transaction sends no event. A socket
failure does not undo a persisted message or fail its successful POST.

Use one backend worker: the existing manager is process-local. Delivery is best
effort, with no replay, broker or durable outbox. On initial connection and every
reconnect, fetch REST history **after** the initial snapshot; invalidate cached
pages on logout/account switch and refetch on focus or periodically (e.g. every
15 seconds while the chat is visible) to recover a missed event without a socket
reconnect. A temporarily unavailable database returns 503; retry GET with backoff.
Do not blindly retry POST after an ambiguous network failure: check history first,
since basic messaging has no idempotency key and resending can create duplicates.

Every outbound frame revalidates the login session. Logout disconnects that
session's tabs; independent login sessions remain valid. Deletion/expiry is
caught on the next outbound check or existing 10-second idle check. Requests or
frames already authorized and in flight when revocation commits cannot be
recalled. An invalidation racing a block/deletion conveys no conversation data;
the subsequent REST check enforces current visibility.

## Complete two-user flow for Pedro (#93)

1. Register/login Alice and Bob through the existing auth API in independent
   browser sessions. Keep HTTPS and the same origin for cookie and `/ws` use.
2. Alice POSTs `/api/v1/friends/request/<bob-id>`; Bob POSTs
   `/api/v1/friends/accept/<alice-id>`. Both connect the existing `/ws` hook.
3. Open Bob from Alice's friends list. GET `/api/v1/messages/<bob-id>`;
   show the empty state and enable sending when `can_send` is true.
4. Alice POSTs `{"body":"Hello"}` to that same URL. Display the normalized
   201 message and stable ID. On `messages_changed`, Bob GETs his history with
   Alice and sees the same message with Alice as sender; Alice's other tabs refresh.
5. Bob replies through POST using Alice's ID. Alice reloads/reconnects and sees
   both persisted messages. Load older pages with `next_before_id`; render as text.
6. A third user querying Alice's or Bob's ID sees only their own pair (usually
   empty), and cannot use Alice/Bob message IDs as history cursors.
7. Unfriend: history stays, sending becomes unavailable. Block: hide history;
   show the appropriate 409/404 UI without claiming delivery. Delete a disposable
   account through the existing emailed confirmation flow: its conversations
   disappear and the remaining user's unrelated history still loads.

Implement loading, empty, older-page loading, failed-send and retry-GET states.
Keep optimistic messages visibly pending until 201, and restore the composer
on rejection. #52 remains open until the frontend and two-browser demonstration
pass. No frontend implementation is included in #92.

Detailed baseline, security, runtime and compatibility evidence is recorded in
[private-messaging-validation.md](private-messaging-validation.md).
