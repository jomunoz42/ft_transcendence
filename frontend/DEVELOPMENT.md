# Frontend

Frontend workspace for **MyPlaylist / ft_transcendence**, primarily maintained
by Pedro.

## Stack

- React
- TypeScript
- Vite
- Node.js 22
- Docker

## Frontend features

- Responsive app shell with Home, Friends, Settings, login, registration,
  and member profile views.
- Account forms with native constraints, client-side checks, and accessible
  field and request error feedback.
- Top 10 lists with Spotify search-backed song additions.
- Member profiles with Top 10 and comments through the profile API.
- WebSocket presence snapshots and updates, with unknown/reconnecting states
  when the connection is unavailable.
- Profile display-name and Top 10 visibility settings, plus light/dark themes.
- Keyboard skip link and focus indicators, semantic navigation, reduced-motion
  support, and mobile layouts.

Private chat is available between accepted friends. Conversations load and
send messages through the backend, then refresh when the WebSocket reports a
message change.

## Styling changes and Docker

After changing the frontend dependencies, rebuild and recreate the frontend
service so the container's `/app/node_modules` volume is initialized from the
updated image:

```bash
docker compose up -d --build frontend
```

For a local non-Docker install, run `npm ci` from this directory, then use
`npm run dev` or `npm run build`.

## Local HTTPS and presence

The default Compose deployment serves the frontend at
`https://myplaylist.localhost:8443` through
Caddy. Caddy forwards `/api/*` and `/ws` to the backend and supports WebSocket
upgrades. Vite and FastAPI ports 5173 and 8000 are internal to Docker; they
are not published on the host. Browser sessions use Secure cookies, and the
browser connects to `wss://myplaylist.localhost:8443/ws` on the same origin.
The `localhost` and `127.0.0.1` hostnames also work on port 8443 when used
consistently for login and WebSockets. Vite permits `.localhost` names by
default, so its host validation stays enabled without an extra allowlist.

Follow the [README certificate trust instructions](../README.md#trust-local-https-once-per-machinebrowser)
before testing login or presence. For `npm run dev` outside Docker, the Vite
proxy needs a backend address reachable from the host. Its default
`http://localhost:8000` target does not reach the backend under the normal
Compose configuration.

## Run

From `frontend/`, this runs Vite alone; API and WebSocket features require a
reachable backend. Use the root README for the complete Compose deployment.

```bash
docker build -t transcendence-frontend .
docker run --rm -p 5173:5173 transcendence-frontend
```
