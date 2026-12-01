# Issue #49 frontend compliance audit

## Styling solution

The frontend uses Tailwind CSS 4 through `@tailwindcss/vite`. The CSS entry point
imports Tailwind's theme and utilities, then the existing MyPlaylist styles.
Tailwind Preflight is omitted so native controls and the established light/dark
theme keep their current appearance. The Vite build generates only utilities
used by the React source.

This is used for shared layout behavior, not just installed as a dependency:

- `Shell` uses `min-h-screen` and `min-w-0` on the reusable app shell.
- `AuthPage` and `AuthForm` use `grid place-items-center` for both account forms.
- `LegalFooter` uses `flex flex-wrap justify-center` wherever the footer appears.

The corresponding duplicate CSS declarations were removed. The existing
component CSS and theme variables remain the source of colors and visual detail.

## Session restoration

`GET /api/v1/auth/session` returns only `{ "authenticated": boolean }` with
`Cache-Control: no-store`; no user data or token details are exposed. A signed-in
browser then loads the user through the protected `GET /api/v1/auth/me`. A logged-out
browser does not call `/me`, so the expected anonymous state produces no 401 in
Chrome DevTools. Protected `/me` and other protected routes still return 401.
The `Secure` cookie, reload restoration, and 42 OAuth flow are unchanged.

During logout the signed-in view unmounts while the request runs. Home page
requests are aborted on unmount, preventing an in-flight friends count request
from returning a visible 401 after the session is ended. A failed logout restores
the signed-in view and leaves the existing error handling available.

## Browser audit

Automated browser checks ran against a separate HTTPS Vite server on port 15449
and an isolated `issue49` PostgreSQL/backend Compose project. The browser was
Chrome for Testing **158.0.8127.88 for Linux**, the stable Linux version listed
in the [official Chrome for Testing release feed](https://googlechromelabs.github.io/chrome-for-testing/last-known-good-versions-with-downloads.json)
on 1 December 2026. A temporary self-signed certificate was accepted by the
automated browser; no existing acceptance deployment was modified.

| Viewport | Pages checked |
| --- | --- |
| 1440 × 900 | Login, registration, home, search, friends, member profile, settings, chat, privacy, terms |
| 768 × 1024 | Same |
| 390 × 844 | Same, plus dark theme and mobile account menu |
| 320 × 700 | Same |

There were **54 page-view checks** across signed-in and anonymous states.
No page had horizontal document overflow, and none produced Chrome warning or
error log entries when opened with valid test data. Registration's native empty
form validation, login, account menu dismissal with Escape, mobile logout,
desktop sidebar expansion on keyboard focus, and light/dark theme rendering
were exercised. Both real test accounts were friends, so the profile and chat
routes returned content rather than expected 404 states.

Chrome's network log showed anonymous `/auth/session` **200** with no `/auth/me`
request; login **200**; reload `/auth/session` **200** then protected `/auth/me`
**200**; logout **204**; and anonymous reload `/auth/session` **200**. A rapid
login/logout check initially reproduced an in-flight `/friends` **401** in two
of three runs. After aborting Home requests on unmount, three repeat rapid
logout runs had no warning or error entries. The Vite development build emitted
only its usual debug connection messages and React's DevTools information line.

## Automated gates and remaining acceptance

- Frontend: 86 tests passed across 11 files; typecheck and production build passed.
- Lint: passed with one existing `useNotifications.ts:36` warning.
- Backend: 51 focused auth, OAuth and WebSocket tests passed. Pytest emitted an
  upstream Starlette/httpx deprecation warning in the test runner.
- `git diff --check`: passed.

Manual acceptance remains for visual sign-off in a normal, trusted-certificate
Chrome profile and a live 42 OAuth round trip with configured 42 credentials.
The automated browser used a disposable local database and did not verify an
external OAuth provider.

## Coordination

Active PR #113 changes chat and notification files, which this branch does not
edit. PR #95 edits `Shell.tsx` and `HomePage.tsx`; PR #96 edits `HomePage.tsx`.
The edits to those two components here are limited to shared shell utilities and
request cancellation on logout, so these PRs need a rebase/conflict review.
PRs #112 and #114 have no changed-file overlap with this branch. Avatar work
for #89 and the Top 10 behavior in #95/#96 were not changed.
