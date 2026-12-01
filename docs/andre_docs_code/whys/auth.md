# Why's — auth

Why André's auth code is built the way it is. How to *use* it is in
[`../auth.md`](../auth.md).

## Why Argon2 for passwords?

- **Hashed and salted:** the subject requires it. A leaked database leaks no
  passwords, and two users with the same password get different hashes.
- **Slow on purpose.** A login barely notices, but an attacker trying billions of
  guesses is slowed enormously. Fast hashes like SHA-256 are the wrong tool here.
- **Over bcrypt.** Argon2 won the Password Hashing Competition and is OWASP's first
  recommendation. bcrypt is older and weaker against GPUs.

## Why SHA-256 for session tokens, if passwords use Argon2?

| | Password | Session token |
|---|---|---|
| Chosen by | a human | the server, 32 random bytes |
| Guessable? | yes | no |
| Hashed with | Argon2 (slow, salted) | SHA-256 (fast, unsalted) |

- Slowness only protects guessable secrets, and a random token has nothing to guess.
- The token must be searchable. Each request hashes the cookie and finds it with
  one indexed query. Argon2's random salt would make that impossible.
- It runs on every request: Argon2 costs ~50–100 ms, SHA-256 costs microseconds.

The token is still hashed, so a leaked `sessions` table cannot be used to log in.

## Why does `verify_password` return `False` instead of raising?

The library raises on a wrong password *and* on a corrupt stored hash. Returning
`False` keeps login code a plain `if not verify_password(...)`, and a corrupt row
means "login failed" instead of a 500 error.

## Why does `register_user` insert and catch the error, instead of checking first?

Checking "is this email free?" and then inserting leaves a gap: two people
registering the same email at the same moment both see "free". Inserting straight
away lets the unique index on `users.email` decide, and only one insert can win.
The insert runs inside a savepoint, so the loser's failed insert is undone
without breaking the rest of the caller's transaction.

The `session.flush()` just before the savepoint writes the caller's own pending
changes first. Without it, a broken change of theirs would fail inside the
savepoint and be reported as `EmailTaken`. `create_friendship` does the same.
NUL characters are rejected up front because Postgres text cannot store them;
they would otherwise crash as a 500 error.

## Why is the email check so loose?

It only checks one `@`, something before it, a dot after it, and no spaces. Real
email rules are complicated and a strict check rejects valid addresses. The only
way to know an address works is to send it a message, and that is not in V1.

It does require ASCII. Python's `lower()` and Postgres's `lower()` can disagree
on letters like `İ`, and then the stored email and the login lookup would not
match. Real addresses are almost always ASCII.

## Why are passwords never stripped, when emails are?

A space is a valid password character. Stripping it would make `" hunter22 "`
and `"hunter22"` the same password, which is wrong. The 128-character limit
just keeps the input bounded. It is not about speed: Argon2 takes about the same
time for a short or a long password.

## Why does a failed login for an unknown email still hash a password?

A wrong password costs one Argon2 check (~50 ms). Without the dummy check, an
unknown email would answer in ~1 ms, and the time alone would tell an attacker
which emails are registered, even with the same error message.

## Why a session cookie and not a JWT?

The team agreed on it in issue #14.

- Logout really ends the session: the database row is deleted, so a copied
  cookie stops working at once. A JWT stays valid until it expires.
- The cookie is `HttpOnly`, so a script injected into the page cannot steal it.
  A JWT is usually kept in `localStorage`, where any script can read it.
- Browsers send the cookie on WebSocket connections too, so real-time features
  reuse the same login with no extra work.
- No signing secret to manage, so there is no `JWT_SECRET`.

## Why does `start_session` send the lifetime as seconds?

So a session lasts exactly 168 hours, whatever timezone the database uses.

- A Python `timedelta(days=7)` reaches Postgres as `interval '7 days'`, and
  Postgres adds days on the calendar: "same clock time, 7 days later".
- In a timezone with summer time, a week that crosses the clock change is
  167 or 169 hours long. In UTC (our containers) it is always 168.
- `timedelta(hours=168)` does not help: Python stores it as 7 days, so the
  driver still sends `'7 days'`.
- `make_interval(secs => 604800)` is a fixed length of time, so the clock
  change cannot stretch it. The test forces a timezone whose clocks jump during
  that week, so it fails every time if this goes back to days.

## Why can a 42 user have no password?

42 checks the password, not us, so we never have one to store.

- `password_hash` is NULL for these users. A random unusable hash would keep
  the column NOT NULL, but it would claim a password that does not exist.
- `authenticate` treats NULL like an unknown email: same 401, same timing.
- The migration's downgrade fails while any such user exists: it cannot invent
  a password for them.
- We keep no 42 access token. It is used once to read `/v2/me`, then dropped,
  so it cannot leak. The login itself is our normal session cookie.

## Why are 42 accounts linked by id and not by email?

The 42 numeric id never changes; the email can.

- `oauth_accounts` keys on `(provider, provider_id)`, so a changed 42 email
  still finds the same user, and Google can reuse the table later.
- Matching by email would log anyone whose 42 email equals a password
  account's email into that account. So that case is a 409, and no link is made.
