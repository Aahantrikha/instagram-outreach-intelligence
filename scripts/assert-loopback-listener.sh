#!/bin/sh
set -eu
port=${1:?Usage: assert-loopback-listener.sh <port>}
case "$port" in *[!0-9]*|'') echo "Port must be numeric." >&2; exit 2;; esac
if [ "$port" -lt 1 ] || [ "$port" -gt 65535 ]; then echo "Port must be between 1 and 65535." >&2; exit 2; fi
if ! command -v lsof >/dev/null 2>&1; then echo "Cannot inspect TCP listeners (lsof missing); refusing to assume n8n is loopback-only." >&2; exit 1; fi
set +e
lines=$(lsof -nP -iTCP:"$port" -sTCP:LISTEN 2>&1)
status=$?
set -e
if [ "$status" -gt 1 ] || { [ "$status" -eq 1 ] && [ -n "$lines" ]; }; then echo "Could not inspect TCP listeners on port $port: $lines" >&2; exit 1; fi
addresses=$(printf '%s\n' "$lines" | awk 'NR > 1 { print $9 }')
if [ -z "$addresses" ]; then echo none; exit 0; fi
while IFS= read -r endpoint; do
  case "$endpoint" in
    "127.0.0.1:$port"|"[::1]:$port") ;;
    *) echo "Port $port has a non-loopback TCP listener ($endpoint); refusing to continue." >&2; exit 1;;
  esac
done <<EOF
$addresses
EOF
printf '%s\n' "$addresses"
