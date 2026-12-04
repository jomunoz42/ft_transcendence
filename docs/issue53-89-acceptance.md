# Issues #53 and #89 — profile and avatar acceptance

## Tested revisions and decision

| Scope | Revision tested | Result |
| --- | --- | --- |
| #53 Settings loading race | `origin/main` `c2879822ce840ad4a0ca5e7d2022d8a007f2cb12` plus the local commit on `fix/issue53-settings-loading-race` | PASS for the focused loading, editing and persistence criteria below. |
| #89 avatar integration | `origin/main` `c2879822ce840ad4a0ca5e7d2022d8a007f2cb12` plus PR #118 remote head `69035de08052a7c8283f698772e190ad50024987`, applied without a merge commit; integrated tree `7f06f2c28ec944d88125baddfb1e6ffb4393bd99` | PASS on that temporary integration. |

These are **separate tested trees**. PR #118 is not part of the #53 fix branch. After both changes are integrated on main, repeat the focused browser checks below before closing either issue. Neither issue was closed here. André's backend avatar routes and PostgreSQL tests are retained; Pedro's PR #118 supplies the frontend avatar controls and blocked-directory display.

## Criterion matrix

| Issue | Criterion | Result | Evidence |
| --- | --- | --- | --- |
| #53 | Prevent editing and submission before authoritative profile load | PASS | Delayed-response regression and Chrome test kept name, bio, visibility and Save disabled until the profile request succeeded. |
| #53 | Failed initial load is safe | PASS | Failed-response regression displayed the error, kept all profile controls disabled and sent no update. |
| #53 | Edit and persist profile fields after load | PASS | Chrome saved name, bio and Top 10 visibility; API values and the UI after refresh matched. Existing validation feedback test still passed. |
| #89 | Default avatar, upload, replace and remove in UI | PASS | Two new users received the default avatar; Chrome uploaded and replaced two PNGs, observed a changed cache URL, then removed the custom avatar and saw the default. |
| #89 | Persist after refresh and backend restart | PASS | Chrome rendered the stored WebP after refresh and a disposable backend restart. |
| #89 | Other-user and shared UI display | PASS | A second authenticated Chrome context fetched the WebP (200); it appeared on Home, member profile, friends row and account sidebar. |
| #89 | Reject invalid uploads | PASS | Unsupported type and oversized file were refused in UI; malformed PNG received safe format feedback. Backend avatar tests covered 413/415 and image limits. |
| #89 | Block both directions without failed directory images | PASS | Direct protected avatar access returned 404; each blocked directory rendered the default avatar and generated zero failed image requests. |
| #89 | Unblock and logout | PASS | Unblocking restored avatar access (200); logout changed the former user's access to 401 while the other account retained access. |
| #53/#89 | Friendship, presence and profile compatibility | PASS on PR #118 integration | Two independent Chrome contexts accepted friendship, displayed one friend and Online presence, and loaded the other profile. Earlier #50/#52 evidence was reused. |

On the #53 fix branch, **115 frontend tests passed across 20 files**; typecheck, production build and `git diff --check` passed. Lint had zero errors and the existing `react(set-state-in-effect)` warning at `src/hooks/useNotifications.ts:36`. On the temporary #89 integration, **120 frontend tests passed across 21 files**, typecheck passed, and **96 targeted backend avatar/profile/input tests passed** with one dependency deprecation warning. The isolated HTTPS certificate verified successfully. No application source was altered during #89 acceptance.

## Repeatable focused browser check

1. Use a disposable PostgreSQL 17/HTTPS deployment and generated accounts in two independent Chrome contexts. Follow the repository README's local Caddy CA instructions. Never record credentials, session cookies or deletion tokens in evidence.
2. For #53, hold the initial Settings `GET /api/v1/profiles/me` response. Confirm name, bio, visibility and Save are disabled and cannot submit. Release a valid response; edit all three fields, save, refresh, and compare the UI with `GET /api/v1/profiles/me`. Repeat with a failed read: controls remain disabled, the error is visible and no update is sent.
3. For #89 after PR #118 integration, confirm default avatars for both accounts. Upload a small PNG through Settings, replace it with a different PNG, refresh and restart the disposable backend; check the custom image on Home, member profile, friends row and sidebar. Remove it and confirm the default returns.
4. Try an unsupported file, a malformed image declared as PNG, and a file over 2 MB. Expect safe validation, no 5xx and no replacement of the prior avatar.
5. From each account in turn, block the other. Check the protected avatar returns 404, the people directory uses the default avatar, and Chrome records no failed image requests. Unblock and confirm avatar access returns 200. Log out one account and confirm its protected avatar request returns 401.

The #89 result does not depend on live Spotify credentials. Live Spotify search/add remains a separate #51 acceptance requirement.
