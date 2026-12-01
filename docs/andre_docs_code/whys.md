# André's code docs — Why's

Why André's database and auth code is built the way it is: an index of the
answers, which live in [`whys/database.md`](whys/database.md) and
[`whys/auth.md`](whys/auth.md). How to *use* the
code is in [`database.md`](database.md) and [`auth.md`](auth.md). Got a question
that is not here? Ask André, and the answer gets added.

**Database**
- [Why SQLAlchemy + Alembic, and what does each do?](whys/database.md#why-sqlalchemy--alembic-and-what-does-each-do)
- [Why one migration file per change?](whys/database.md#why-one-migration-file-per-change)
- [Why does DB code live in `backend/app/db/` and not `database/`?](whys/database.md#why-does-db-code-live-in-backendappdb-and-not-database)
- [Why do friend requests work this way?](whys/database.md#why-do-friend-requests-work-this-way)
- [Why are the rules in the route module and not in `crud/`?](whys/database.md#why-are-the-rules-in-the-route-module-and-not-in-crud)
- [Why does `list_friends` leave out deleted accounts, but `are_friends` does not?](whys/database.md#why-does-list_friends-leave-out-deleted-accounts-but-are_friends-does-not)
- [Why bigint ids, and not unsigned or UUID?](whys/database.md#why-bigint-ids-and-not-unsigned-or-uuid)
- [Why are rules enforced by Postgres and not only in Python?](whys/database.md#why-are-rules-enforced-by-postgres-and-not-only-in-python)
- [Why is the Top 10 rank check deferrable, but immediate by default?](whys/database.md#why-is-the-top-10-rank-check-deferrable-but-immediate-by-default)
- [Why was there an unused-columns audit, and what did it drop?](whys/database.md#why-was-there-an-unused-columns-audit-and-what-did-it-drop)

**Auth**
- [Why Argon2 for passwords?](whys/auth.md#why-argon2-for-passwords)
- [Why SHA-256 for session tokens, if passwords use Argon2?](whys/auth.md#why-sha-256-for-session-tokens-if-passwords-use-argon2)
- [Why does `verify_password` return `False` instead of raising?](whys/auth.md#why-does-verify_password-return-false-instead-of-raising)
- [Why does `register_user` insert and catch the error, instead of checking first?](whys/auth.md#why-does-register_user-insert-and-catch-the-error-instead-of-checking-first)
- [Why is the email check so loose?](whys/auth.md#why-is-the-email-check-so-loose)
- [Why are passwords never stripped, when emails are?](whys/auth.md#why-are-passwords-never-stripped-when-emails-are)
- [Why does a failed login for an unknown email still hash a password?](whys/auth.md#why-does-a-failed-login-for-an-unknown-email-still-hash-a-password)
- [Why a session cookie and not a JWT?](whys/auth.md#why-a-session-cookie-and-not-a-jwt)
- [Why does `start_session` send the lifetime as seconds?](whys/auth.md#why-does-start_session-send-the-lifetime-as-seconds)
- [Why can a 42 user have no password?](whys/auth.md#why-can-a-42-user-have-no-password)
- [Why are 42 accounts linked by id and not by email?](whys/auth.md#why-are-42-accounts-linked-by-id-and-not-by-email)

---
