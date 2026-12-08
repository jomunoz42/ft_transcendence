#!/bin/sh
# Trust (or stop trusting) Caddy's local CA in this user's Chrome/Chromium and
# Firefox certificate stores, so https://myplaylist.localhost shows as secure.
#
#   scripts/trust-local-ca.sh add      # used by `make trust`
#   scripts/trust-local-ca.sh remove   # used by `make untrust`
#
# Only the public root certificate is read; the CA private key never leaves the
# Caddy volume. No sudo is needed: certutil comes from the host if installed,
# otherwise from a small local Docker image.

set -eu

ACTION=${1:-add}
COMPOSE=${COMPOSE:-docker compose}
NAME="ft_transcendence local CA"
CA_PATH=/data/caddy/pki/authorities/local/root.crt
CA_FILE=.scratch/caddy-root.crt
CERTUTIL_IMAGE=ft_transcendence-certutil

case "$ACTION" in
	add | remove) ;;
	*) echo "usage: $0 add|remove" >&2; exit 2 ;;
esac

# Every NSS database a Linux browser may read for this user.
find_databases() {
	# Chrome and Chromium; create the shared store so a never-opened Chrome uses it.
	if [ "$ACTION" = add ] && [ ! -d "$HOME/.pki/nssdb" ]; then
		mkdir -p "$HOME/.pki/nssdb"
		NEW_DATABASE="$HOME/.pki/nssdb"
	fi
	for dir in "$HOME/.pki/nssdb" "$HOME/snap/chromium/current/.pki/nssdb" \
		"$HOME"/.mozilla/firefox/*/ "$HOME"/snap/firefox/common/.mozilla/firefox/*/; do
		dir=${dir%/}
		if [ "$dir" = "${NEW_DATABASE:-}" ] || [ -f "$dir/cert9.db" ]; then
			printf '%s\n' "$dir"
		fi
	done
}

# Run a shell snippet that uses certutil, with the host's certutil or in Docker.
run_certutil() {
	snippet=$1
	shift
	if command -v certutil >/dev/null 2>&1; then
		sh -c "$snippet" sh "$@"
		return
	fi
	if ! docker image inspect "$CERTUTIL_IMAGE" >/dev/null 2>&1; then
		echo "Building a small image with certutil (once)..."
		printf 'FROM alpine:3.25\nRUN apk add --no-cache nss-tools\n' \
			| docker build -q -t "$CERTUTIL_IMAGE" - >/dev/null
	fi
	# Files must stay owned by this user. Rootless Docker already maps container
	# root to this user; rootful Docker needs an explicit --user.
	user_flag=""
	if ! docker info -f '{{.SecurityOptions}}' 2>/dev/null | grep -q rootless; then
		user_flag="--user $(id -u):$(id -g)"
	fi
	# shellcheck disable=SC2086
	docker run --rm $user_flag -v "$HOME:$HOME" -v "$PWD/.scratch:$PWD/.scratch:ro" \
		-w "$PWD" "$CERTUTIL_IMAGE" sh -c "$snippet" sh "$@"
}

# Snippets run by certutil's shell; their variables expand there, not here.
# Deleting before adding makes `add` idempotent and replaces an older CA.
# shellcheck disable=SC2016
REMOVE='name=$1; shift
for db; do
	while certutil -D -d "sql:$db" -n "$name" >/dev/null 2>&1; do :; done
	echo "  removed from $db"
done'
# shellcheck disable=SC2016
ADD='ca=$1; name=$2; shift 2
for db; do
	[ -f "$db/cert9.db" ] || certutil -N -d "sql:$db" --empty-password
	while certutil -D -d "sql:$db" -n "$name" >/dev/null 2>&1; do :; done
	certutil -A -d "sql:$db" -n "$name" -t "C,," -i "$ca"
	echo "  trusted in $db"
done'

if [ "$ACTION" = remove ]; then
	databases=$(find_databases)
	if [ -z "$databases" ]; then
		echo "No Chrome or Firefox certificate store found; nothing to remove."
		exit 0
	fi
	echo "Removing \"$NAME\":"
	# shellcheck disable=SC2086
	run_certutil "$REMOVE" "$NAME" $databases
	echo "Restart your browser."
	exit 0
fi

# Caddy creates its CA shortly after start; wait for it briefly.
mkdir -p .scratch
attempt=0
until $COMPOSE exec -T caddy cat "$CA_PATH" > "$CA_FILE" 2>/dev/null && [ -s "$CA_FILE" ]; do
	attempt=$((attempt + 1))
	if [ "$attempt" -ge 30 ]; then
		rm -f "$CA_FILE"
		echo "Could not read Caddy's CA. Start the stack with 'make up' first." >&2
		exit 1
	fi
	sleep 1
done
if ! grep -q 'BEGIN CERTIFICATE' "$CA_FILE" || grep -q 'PRIVATE KEY' "$CA_FILE"; then
	rm -f "$CA_FILE"
	echo "Caddy returned something other than a public certificate; nothing was trusted." >&2
	exit 1
fi

databases=$(find_databases)
echo "Trusting \"$NAME\" (public certificate $CA_FILE):"
# shellcheck disable=SC2086
run_certutil "$ADD" "$CA_FILE" "$NAME" $databases
echo "Restart your browser, then open https://myplaylist.localhost:${HTTPS_PORT:-8443}"
