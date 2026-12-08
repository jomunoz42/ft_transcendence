#!/bin/sh
# Optional user-level trust for the local development CA. Never use sudo.
set -eu
ca=$(pwd)/.scratch/caddy-root.crt
nickname="MyPlaylist Local CA"
fallback() {
    printf '%s\n' "Chrome trust not configured automatically. Import $ca into Chrome's local trusted authorities; see docs/deployment.md." >&2
    exit 0
}
[ -f "$ca" ] || fallback
command -v google-chrome >/dev/null 2>&1 || fallback
command -v openssl >/dev/null 2>&1 || fallback
fingerprint=$(openssl x509 -in "$ca" -noout -fingerprint -sha256) || fallback
# Chromium uses the legacy NSS database if it exists; newer versions may
# otherwise use the XDG data directory. Prefer the existing legacy database.
db="$HOME/.pki/nssdb"
if [ ! -f "$db/cert9.db" ] && [ -f "${XDG_DATA_HOME:-$HOME/.local/share}/pki/nssdb/cert9.db" ]; then
    db="${XDG_DATA_HOME:-$HOME/.local/share}/pki/nssdb"
fi
tool=$(command -v certutil || true)
if [ -z "$tool" ] && [ -x .scratch/nss-tools/usr/bin/certutil ]; then
    tool=$(pwd)/.scratch/nss-tools/usr/bin/certutil
fi
# Check the actual certificate and its SSL trust, not just its nickname.
is_current() {
    [ -n "$tool" ] && [ -f "$db/cert9.db" ] || return 1
    existing=$("$tool" -L -d "sql:$db" -n "$nickname" -a 2>/dev/null | openssl x509 -noout -fingerprint -sha256 2>/dev/null) || return 1
    [ "$existing" = "$fingerprint" ] || return 1
    "$tool" -L -d "sql:$db" | awk -v name="$nickname" 'index($0,name)==1 && substr($NF,1,1)=="C" {found=1} END {exit !found}'
}
if is_current; then
    echo "Chrome certificate already registered."
    exit 0
fi
# Trusting a CA grants it authority for TLS websites in this user store.
# Never modify the store in a noninteractive invocation.
[ -t 0 ] || fallback
printf '%s\n' "This adds the verified local Caddy CA to your user NSS trust store: $db" "$fingerprint" "The CA can issue trusted TLS website certificates. Only proceed on a machine/account you are authorized to configure."
printf 'Trust the MyPlaylist local CA in Chrome? [y/N]: '
IFS= read -r answer || fallback
case "$answer" in y|Y|yes|YES) ;; *) fallback ;; esac
if [ -z "$tool" ]; then
    command -v apt >/dev/null 2>&1 && command -v dpkg-deb >/dev/null 2>&1 || fallback
    mkdir -p .scratch/nss-tools
    (
        cd .scratch/nss-tools
        apt download libnss3-tools &&
        dpkg-deb -x libnss3-tools_*.deb .
    ) || fallback
    tool=$(pwd)/.scratch/nss-tools/usr/bin/certutil
fi
[ -x "$tool" ] || fallback
# If no database exists, use the newer Chrome default. Existing databases
# are never reinitialized.
if [ ! -f "$db/cert9.db" ]; then
    db="${XDG_DATA_HOME:-$HOME/.local/share}/pki/nssdb"
    mkdir -p "$db" || fallback
    if [ ! -f "$db/cert9.db" ]; then
        "$tool" -N --empty-password -d "sql:$db" || fallback
    fi
fi
"$tool" -L -d "sql:$db" >/dev/null || fallback
# Replace only our own named entry if its fingerprint changed.
if "$tool" -L -d "sql:$db" -n "$nickname" >/dev/null 2>&1; then
    existing=$("$tool" -L -d "sql:$db" -n "$nickname" -a | openssl x509 -noout -fingerprint -sha256) || fallback
    if [ "$existing" = "$fingerprint" ]; then
        "$tool" -M -d "sql:$db" -n "$nickname" -t "C,," || fallback
    else
        "$tool" -D -d "sql:$db" -n "$nickname" || fallback
        "$tool" -A -d "sql:$db" -n "$nickname" -t "C,," -a -i "$ca" || fallback
    fi
else
    "$tool" -A -d "sql:$db" -n "$nickname" -t "C,," -a -i "$ca" || fallback
fi
is_current || fallback
echo "Chrome certificate registered successfully. Restart Chrome if already running."
