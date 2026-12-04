# Integrated acceptance: issues #50, #51 and #52

Tested 2026-12-03 on `origin/main` commit `c2879822ce840ad4a0ca5e7d2022d8a007f2cb12` in a disposable Docker Compose project with PostgreSQL 17, Caddy HTTPS/WSS, and two independent Chrome contexts (1280×800 and 390×844). PRs #95 and #96 are included. No application source was changed.

The isolated frontend started with freshly installed Tailwind dependencies. The repository's older local `node_modules` lacked `tailwindcss` and `@tailwindcss/vite`; this did not reproduce in the clean container. `curl` verified the local Caddy CA and HTTPS response. Chrome was configured to ignore certificate errors for this disposable local CA, so browser trust without that exception was not established.

## Issue #51 — Top 10

| Criterion | Result | Evidence |
| --- | --- | --- |
| Add from live Spotify search | NOT TESTED | Spotify token endpoint returned `400 invalid_client` with the available local credentials; browser search returned 500. User chose to continue without live Spotify. |
| Add from catalog search; authoritative IDs | PASS | Browser added three seeded catalog songs; API and database returned distinct song IDs 1–3 and entry IDs 1–3. |
| Remove, consecutive swaps and sparse-rank reorder | PASS | Two consecutive browser swaps changed entry order 1,2,3 to 2,3,1. Removing an entry left ranks 1,3; browser reorder compacted them to 1,2. |
| Persist after refresh and container restart | PASS | Entry IDs and ranks survived browser refresh and backend container restart; a fresh login rendered both rows. |
| Public, private, friend and blocked visibility | PASS | Other account received 403 for private Top 10, 200 after public or accepted friendship, and 404 for profile/Top 10 after block. |
| Ownership, duplicates and rank validation | PASS | Other account's write returned 403; duplicate song 409; rank 0 and 11 returned 422. Simultaneous duplicate adds returned 200/409 with one row and unique ranks. |
| Editor loads existing entries during navigation | FAIL | Clicking Edit list while Home still showed “Loading your Top10…” opened an empty editor although three entries existed. Waiting for profile load showed the entries. |

**Closure:** Do not close #51. Live Spotify remains unverified, and the editor loading race is a reproduced defect.

## Issue #52 — User interaction

| Criterion | Result | Evidence |
| --- | --- | --- |
| View another user's profile | PASS | Account A opened account B's profile in Chrome; name and profile hero appeared. |
| Send, accept and remove friendship; friends lists | PASS | A sent through UI, B accepted through UI, both displayed `Friends (1)`; A removed through UI and displayed `Friends (0)`. Friend list API confirmed B's ID before removal. |
| Online status | PASS | Both concurrently authenticated browsers displayed the other user Online and received WSS presence frames. |
| Private messages and live delivery | PASS | A's UI message appeared in B's open conversation without refresh; B's reply appeared in A's. Both histories survived refresh. |
| Reject unauthorized access and impersonation | PASS | Anonymous history returned 401; forged `sender_id` returned 422; invalid cursor returned 404. |
| Unfriend and block restrictions | PASS | After unfriend, history remained visible, composer was disabled and direct send returned 403. After block, B's profile, Top 10 and conversation requests returned 404. |

**Closure:** #52 meets its listed acceptance criteria and can be closed by the project owner. No issue was closed during this validation.

## Issue #50 — Mandatory requirements

| Criterion | Result | Evidence |
| --- | --- | --- |
| Independent registration, login and logout | PASS | Two separate Chrome contexts registered and remained authenticated concurrently. A's logout changed `/auth/me` from 200 to 401 while B remained 200. |
| Protected data and session isolation | PASS | B could not write A's Top 10 (403); private Top 10 was denied (403); blocked profile and conversation requests returned 404. |
| Salted password hashing and no exposed credentials | PASS | Database hashes for equal test passwords were different `$argon2id$` values; API/browser evidence contained no passwords or hashes. |
| Empty, invalid and oversized inputs | PASS | Empty registration, invalid email, oversized name/password/bio/message and empty message returned 422; duplicate email 409; blank profile name was rejected in UI. |
| Malicious inputs on tested surfaces | PASS | NUL name/search returned 422; SQL-like search returned 200 with zero results; an HTML payload in a profile bio rendered as literal text on another user's profile and did not execute. |
| Exposed form and API input validation | PASS | Follow-up inventory below maps every user-facing input group to the previously passing regression cases or 21 new focused disposable-PostgreSQL probes. Bad inputs returned controlled 4xx responses; hostile text was handled as data. |
| Concurrent operations preserve integrity | PASS | Simultaneous same-song adds yielded 200/409, one entry and unique ranks. Two-user friendship, presence and chat also operated concurrently. |
| Browser console, HTTPS/WSS and responsive layout | PASS | No browser page errors in registration or chat flows; WSS presence/message frames arrived in both contexts; CA-verified HTTPS returned 200; no horizontal overflow at 1280×800 or 390×844. Spotify's failed request did generate console errors and is recorded under #51. |
| Repeatable regression procedure | PASS | Full backend and frontend suites ran in the disposable Compose project; browser flows used repeatable Playwright scripts. |

**Closure after focused follow-up:** #50 can be closed by the project owner. Its input validation requirement is covered by the inventory and evidence below; the other #50 criteria already passed. The local browser used a certificate exception for the disposable CA, while `curl` verified the CA and HTTPS; this does not change the HTTPS/WSS result.

### #50 input inventory and focused follow-up (2026-12-03)

The passing 1,082-test backend run and 113-test frontend run above are reused as evidence; they were not repeated. The follow-up ran only cases missing from the first browser report in a new disposable PostgreSQL 17 project at the same commit.

| Exposed input group | Validation evidence |
| --- | --- |
| Registration and login: name, email, password | Initial browser probes for empty, invalid, oversized and duplicate values; `test_register_user.py`, `test_auth_routes.py`, `test_input_validation.py` cover limits, malformed bodies, normalization and lockout. |
| Settings: email, new/current password | Initial browser probes for missing/wrong current password; `test_settings_security.py`, `test_settings_concurrency.py`, `test_input_validation.py` cover bad lengths, malformed email, duplicate email, OAuth-only account and concurrent updates. Focused oversized email/password probes both returned 422. |
| Profile: name, bio, visibility; avatar file | Initial browser probes for blank/oversized/NUL/HTML; `test_input_validation.py` covers null and invalid visibility, plus boundary lengths. Focused invalid visibility returned 422. `test_avatars.py` covers missing login, malformed image, size, pixel limits and blocked access. |
| Catalog and Spotify search: query/filter/sort/order/page/page size | Initial browser catalog and hostile query probes; `test_song_search.py` covers each filter, NUL, wildcard escaping, invalid sort/order/pagination and length; `test_spotify.py` covers the legacy 200-character query boundary with mocked Spotify. Focused oversized artist/album/provider, bad sort and page all returned 422. Live Spotify remains a separate #51 acceptance gap. |
| Top 10: song ID or metadata, rank, entry/user IDs | Initial browser ownership, duplicate and rank probes; `test_top10_routes.py` and `test_top10.py` cover rank, source identity and persistence. Corrected-route focused probes for missing/both song sources, malformed song ID, injected rank and malformed metadata returned 422; oversized user ID returned 404. |
| Friends and people search: search text and relationship IDs | Initial two-browser request/accept/remove/block flow; `test_input_validation.py` covers invalid, negative and oversized friendship IDs; `test_friendship_routes.py` covers relationship state and authorization. |
| Messages: peer ID, body, cursor and pagination | Initial browser empty/oversized body and forged sender probes; `test_messaging_routes.py` covers malformed JSON, NUL, Unicode/length boundaries, hostile text, invalid IDs/cursors and pagination. |
| Comments and reactions: owner/comment IDs, body, reaction value | `test_input_validation.py` covers empty, NUL, oversized and hostile comment text, invalid IDs and reaction values; `test_comments_reactions_routes.py` covers ownership and visibility. Focused oversized comment and invalid reaction both returned 422. Frontend `ProfileInteractions.test.tsx` verifies markup renders as text. |
| Notifications: ID, pagination | `test_notification_routes.py` covers invalid IDs and pagination; focused oversized notification ID returned 422. |
| Privacy: deletion token and confirmation; export/request actions | `test_privacy_deletion.py` and `test_privacy_export.py` cover invalid, tampered, expired and cross-account tokens, cooldown and export; frontend `PrivacySettings.test.tsx` covers form behavior. Focused missing, oversized or hostile tokens and wrong phrase returned 422 or 400. |
| OAuth callback inputs | `test_oauth_42_routes.py` covers invalid state/error callbacks and account conflicts with mocked provider responses. External live OAuth was outside this #50 input-validation follow-up. |

The first focused script mistakenly used `/api/v1/{id}/top10`; those five 404 responses were discarded. The six corrected `/api/v1/profiles/{id}/top10` probes above produced five 422 responses and one 404 for an oversized ID. All 21 valid focused probes returned 4xx; there were no 5xx responses. No credentials, tokens or hashes are in this report.

### #51 handoff for Pedro: editor loading race

1. Use an account with at least two saved Top 10 entries.
2. Navigate away from Home, then return to Home (or refresh Home) and immediately click **Edit list** while “Loading your Top 10…” is still visible. Network throttling makes the timing easier to reproduce.
3. Observe an editor with zero rows even though `GET /api/v1/profiles/me` returns the saved entries. After loading, cancel and reopen the editor: the entries appear. The source path below indicates why the initial empty draft is not refreshed automatically.

Suspected source on tested commit `c287982`: `frontend/src/pages/HomePage.tsx:98` calls `createTop10Draft(profile)` while `profile` is initially null; `frontend/src/lib/top10Editor.ts:17` converts null to `[]`. `frontend/src/components/HomeTop10Section.tsx:147` leaves Edit enabled during loading, and its editing branch renders before its loading branch. The profile fetch later updates `profile`, but nothing rebuilds the open draft. This is a source-based diagnosis, not a code change. #51 remains open for this defect and live Spotify verification.

## Regression results and remaining work

- Backend: 1,082 passed, 1 skipped, 0 failed on PostgreSQL 17. The skipped Caddy upstream logging integration test reported Docker unavailable from inside the backend container. The initial backend run had 77 WebSocket failures because the disposable origin list omitted `https://localhost`; after correcting only that environment setting, the complete suite passed.
- Frontend: 113 tests passed across 19 files; typecheck passed; lint passed with one existing `react(set-state-in-effect)` warning at `src/hooks/useNotifications.ts:36` and zero errors; production build passed.
- Live Spotify: requires valid client credentials in the isolated environment. To complete #51, update the local `.env` without sharing secrets, repeat browser Spotify search/add, and verify authoritative song/entry IDs and persistence.
- #51 editor race: reproduce by navigating Home and clicking Edit list before “Loading your Top10…” clears; verify the editor cannot show or save an empty list while existing entries are loading.
- #50 input validation follow-up is complete above. Additional evaluator viewport sizes or importing the disposable CA into Chrome may be checked if the evaluator requests them; they are not current closure blockers.

Disposable account credentials and session tokens are excluded from this report.
