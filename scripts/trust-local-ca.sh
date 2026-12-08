#!/bin/sh
# Trust or remove Caddy's public local CA in this user's Linux browsers.
set -eu
ACTION=${1:-add}
COMPOSE=${COMPOSE:-docker compose}
NAME="ft_transcendence local CA"
CA_PATH=/data/caddy/pki/authorities/local/root.crt
CA_FILE=.scratch/caddy-root.crt
CERTUTIL_IMAGE=ft_transcendence-certutil
case "$ACTION" in
	add)
		heading="Trusting \"$NAME\" (public certificate $CA_FILE):"
		finished="Restart your browser, then open https://myplaylist.localhost:${HTTPS_PORT:-8443}"
		;;
	remove)
		heading="Removing \"$NAME\":"
		finished="Restart your browser."
		;;
	*) echo "usage: $0 add|remove" >&2; exit 2 ;;
esac

find_databases() {
	chrome_db="$HOME/.pki/nssdb"
	[ "$ACTION" = add ] && mkdir -p "$chrome_db"
	for database in "$chrome_db" "$HOME/snap/chromium/current/.pki/nssdb" \
		"$HOME"/.mozilla/firefox/*/ "$HOME"/snap/firefox/common/.mozilla/firefox/*/; do
		database=${database%/}
		if [ -f "$database/cert9.db" ] || { [ "$ACTION" = add ] && [ "$database" = "$chrome_db" ]; }; then
			printf '%s\n' "$database"
		fi
	done
}

run_certutil() {
	script=$1
	shift
	if command -v certutil >/dev/null 2>&1; then
		sh -c "$script" sh "$@"
		return
	fi
	if ! docker image inspect "$CERTUTIL_IMAGE" >/dev/null 2>&1; then
		echo "Building a small image with certutil (once)..."
		printf 'FROM alpine:3.25\nRUN apk add --no-cache nss-tools\n' \
			| docker build -q -t "$CERTUTIL_IMAGE" - >/dev/null
	fi
	user_flag=""
	docker info -f '{{.SecurityOptions}}' 2>/dev/null | grep -q rootless \
		|| user_flag="--user $(id -u):$(id -g)"
	# shellcheck disable=SC2086
	docker run --rm $user_flag -v "$HOME:$HOME" -v "$PWD/.scratch:$PWD/.scratch:ro" \
		-w "$PWD" "$CERTUTIL_IMAGE" sh -c "$script" sh "$@"
}

# One shell invocation updates every database, avoiding one container per command.
# shellcheck disable=SC2016
UPDATE_DATABASES='action=$1; ca=$2; name=$3; shift 3
for database; do
	if [ "$action" = add ] && [ ! -f "$database/cert9.db" ]; then
		certutil -N -d "sql:$database" --empty-password
	fi
	while certutil -D -d "sql:$database" -n "$name" >/dev/null 2>&1; do :; done
	if [ "$action" = add ]; then
		certutil -A -d "sql:$database" -n "$name" -t "C,," -i "$ca"
		echo "  trusted in $database"
	else
		echo "  removed from $database"
	fi
done'

if [ "$ACTION" = add ]; then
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
fi

databases=$(find_databases)
if [ -z "$databases" ]; then
	echo "No Chrome or Firefox certificate store found; nothing to remove."
	exit 0
fi

echo "$heading"
# shellcheck disable=SC2086
run_certutil "$UPDATE_DATABASES" "$ACTION" "$CA_FILE" "$NAME" $databases
echo "$finished"
