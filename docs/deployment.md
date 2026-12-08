# Deployment and operations

[Back to the README](../README.md)

## Prerequisites

- Docker Engine/Desktop with the Docker Compose v2 plugin, or standalone
  `docker-compose` v1.29 as supported by the Makefile
- Make and permission to run Docker; published Caddy host ports 8080 and 8443
  by default, or two available ports configured in `.env`. Loopback
  ports 5432, 9090 and 3000 must be available (or change `POSTGRES_PORT` for
  PostgreSQL)
- Network access to pull the Python 3.14, Node 22, PostgreSQL 17, Caddy 2,
  Prometheus 3.7.3 and Grafana 12.2.1 images on first build

Host Python and Node installations are unnecessary for `make up`. Docker image
tags and the frontend package lock are the version source; backend Python
dependencies are currently unpinned.

## Environment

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
emails; [privacy operations](privacy-operations.md) describes the local
Mailpit option. Live Spotify search requires `SPOTIFY_CLIENT_ID` and
`SPOTIFY_CLIENT_SECRET`; saved-catalog search works without them. Live 42 OAuth
requires `FT42_CLIENT_ID`, `FT42_CLIENT_SECRET`, a registered
`FT42_REDIRECT_URI` matching the HTTPS callback, and `FRONTEND_URL`. Do not
commit `.env` or use template passwords and secrets for deployment.

## Rootless Docker on school computers

On 42 Lisboa machines, rootless Docker cannot publish host ports 80 and 443
with `net.ipv4.ip_unprivileged_port_start=1024`. The committed `.env.example`
already uses these evaluation settings; copy it to `.env` and set your secrets:

```dotenv
HTTP_PORT=8080
HTTPS_PORT=8443
WEBSOCKET_ALLOWED_ORIGINS=https://myplaylist.localhost:8443,https://localhost:8443,https://127.0.0.1:8443
FRONTEND_URL=https://myplaylist.localhost:8443
FT42_REDIRECT_URI=https://myplaylist.localhost:8443/api/v1/auth/42/callback
```

Keep the other `.env` values and secrets from the template. `HTTP_PORT` and
`HTTPS_PORT` select only the published Caddy **host** ports; Caddy still listens
on 80 and 443 inside Docker. `myplaylist.localhost` resolves to loopback on
the school machines, so no external DNS, `/etc/hosts` edit, or sudo is needed.
Open `https://myplaylist.localhost:8443` for login and WebSockets.
`http://myplaylist.localhost:8080/some/path?x=1` redirects to
`https://myplaylist.localhost:8443/some/path?x=1`. `localhost` and
`127.0.0.1` remain supported fallback hostnames on the same ports. Use one
hostname consistently for login and WebSockets because browser cookies are
host-specific. The frontend derives the WSS URL from the current page, including
its port. Vite, FastAPI, PostgreSQL, Prometheus, and Grafana ports do not change.

The 42 developer portal must register the **exact** canonical
`FT42_REDIRECT_URI`, including `:8443`, before 42 login can complete. If using a
fallback hostname for OAuth, set both `FT42_REDIRECT_URI` and `FRONTEND_URL` to
that hostname and register its exact callback too. Keep OAuth redirect
validation enabled. To use host ports 80/443 elsewhere, override `HTTP_PORT`
and `HTTPS_PORT`, remove `:8443` from the external URLs and origin list, and
register the resulting callback. The `make login` helper reads `HTTPS_PORT`
from `.env` and uses the canonical hostname.

See [realtime development](realtime.md) for WebSocket origins, HTTPS,
presence events, logout behavior, and integration tests.

See [advanced song search](advanced-search.md) for the PostgreSQL search API,
offline demo seed, frontend controls, and verification commands.

## Run

Build and start the complete application:

```bash
make up
```

Compose waits for PostgreSQL to become healthy, then the backend applies pending
Alembic migrations before starting the API. No manual `make migrate` is needed.
Each backend start checks for pending migrations; an up-to-date database keeps
its existing data. If migration fails, the backend logs the error and exits
without serving requests (Compose's restart policy retries it).

Open `https://myplaylist.localhost:8443` after trusting the local certificate
as described below. The fallback hostnames use the same published port.
Caddy redirects the configured HTTP host port to the configured HTTPS host port,
serves Vite, and forwards `/api/*` and `/ws` to FastAPI, including
WebSocket upgrades. API calls use the page's HTTPS origin and WebSockets use WSS.

Vite and FastAPI have no published host ports; ports 5173 and 8000 are internal
to Docker. Source mounts, Vite hot reload, and backend reload remain available.
Prometheus still scrapes `http://backend:8000/metrics` inside Docker. Existing
`.env` files should list exact browser origins in `WEBSOCKET_ALLOWED_ORIGINS`,
including `:8443` when that is the external HTTPS port; `BACKEND_PORT` is no
longer used. Keep the same hostname throughout login and WebSocket use.

## Trust local HTTPS (once per machine/browser)

Caddy generates certificates automatically and keeps its local CA in the
`caddy_data` volume. After `make up`, run in another terminal:

```bash
make trust
```

and restart the browser. `make trust` copies the public CA certificate to
`.scratch/caddy-root.crt` and adds it, trusted only to identify websites, to
every Chrome/Chromium (`~/.pki/nssdb`) and Firefox profile certificate store of
the current user, including snap Firefox. It needs no sudo: it uses the host's
`certutil` if installed, or else a small local Docker image with `nss-tools`.
Running it again replaces the previous entry. `make untrust` removes it. Open
Firefox once before running it, so its profile exists.

To trust the CA manually instead (for example in a Windows browser), export it:

```bash
mkdir -p .scratch
docker compose exec -T caddy cat /data/caddy/pki/authorities/local/root.crt > .scratch/caddy-root.crt
```

Use `docker-compose` instead if using standalone Compose v1. On school computers,
Firefox can trust the CA without administrator access: open Settings → Privacy
& Security, find View Certificates (under Certificates or Connection and software
security → Advanced settings), then choose Authorities → Import. Select
`.scratch/caddy-root.crt` and check “Trust this CA to identify websites.”
Restart Firefox, then open `https://myplaylist.localhost:8443` (or the configured HTTPS
address) and confirm the certificate is trusted. Import the same CA into each
Firefox profile used for testing.

On Debian/Ubuntu machines where you administer the system, an optional way to
trust this public root certificate for command-line clients is:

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
creates a new CA, so run `make trust` again.

Verify TLS without bypassing certificate validation:

```bash
curl --cacert .scratch/caddy-root.crt -I https://myplaylist.localhost:8443
curl --cacert .scratch/caddy-root.crt -i https://myplaylist.localhost:8443/api/v1/auth/me
```

The second request should return `401` when logged out. In the browser, verify a trusted
address bar, registration/login/logout, the `Secure` session cookie, HTTPS API
requests, a `wss://myplaylist.localhost:8443/ws` connection with status `101`
after login, and
Vite hot reload. Check DevTools for certificate, mixed-content, or WebSocket
errors. Direct HTTP access on ports 8000 and 5173 should fail.

## Request-log privacy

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

## Stop and development commands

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

## Fresh-deployment smoke test

Use a separate checkout and a new, unique Compose project name to isolate
the database and Caddy certificate volumes. Ensure the configured HTTP and
HTTPS host ports, 5432, 3000 and 9090 are free. The commands below use the
default evaluation URL; adjust them if you override its hostname or port. Never run
`make db-reset` or `down -v` against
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
curl --cacert .scratch/caddy-root.crt --fail-with-body https://myplaylist.localhost:8443/
curl --cacert .scratch/caddy-root.crt --fail-with-body -i https://myplaylist.localhost:8443/api/v1/auth/register \
  -H 'Content-Type: application/json' \
  -d '{"email":"deployment-smoke@example.com","password":"smoke-password-48","display_name":"Deployment smoke"}'
```

Registration must return HTTP 201; save the returned user ID. Run `make down`
and then `make up` again, keeping the same `.env` and volumes. Once ready:

```bash
curl --cacert .scratch/caddy-root.crt --fail-with-body -i https://myplaylist.localhost:8443/api/v1/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"deployment-smoke@example.com","password":"smoke-password-48"}'
```

Login must return HTTP 200 with the same user ID and display name, proving the
account and profile survived. Stop the disposable stack with `make down`.
Do not remove the normal project's volumes.
