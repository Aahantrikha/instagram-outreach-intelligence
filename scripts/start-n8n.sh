#!/bin/sh
set -eu

health_url=${N8N_HEALTH_URL:-http://127.0.0.1:5678/healthz}
port=${N8N_PORT:-5678}
case "$port" in *[!0-9]*|'') echo "N8N_PORT must be an integer from 1 to 65535." >&2; exit 2;; esac
if [ "$port" -lt 1 ] || [ "$port" -gt 65535 ]; then echo "N8N_PORT must be an integer from 1 to 65535." >&2; exit 2; fi
case "$health_url" in "http://127.0.0.1:$port/"*|"http://[::1]:$port/"*) ;;
  *) echo "N8N_HEALTH_URL must use http://127.0.0.1 (or ::1) on the configured N8N_PORT." >&2; exit 2;;
esac
if ! command -v n8n >/dev/null 2>&1; then
  echo "n8n was not found on PATH. Install or activate your existing local n8n installation, then rerun this script." >&2
  exit 127
fi

script_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd -P)
listener_state=$(sh "$script_dir/assert-loopback-listener.sh" "$port")
if [ "$listener_state" != none ]; then
  if curl --fail --silent --show-error --max-time 2 "$health_url" >/dev/null 2>&1; then
    echo "A loopback-only service responds at $health_url; leaving it untouched."
    exit 0
  fi
  echo "Port $port has a loopback listener, but it did not pass the health check; refusing to start another instance." >&2
  exit 1
fi

echo "Starting the dedicated CRM n8n instance with loopback binding and production concurrency limit 1. Press Ctrl+C to stop it cleanly."
N8N_LISTEN_ADDRESS=127.0.0.1 N8N_HOST=127.0.0.1 N8N_CONCURRENCY_PRODUCTION_LIMIT=1 exec n8n start
