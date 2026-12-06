#!/bin/sh
set -eu
project=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd -P)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT HUP INT TERM
assertions=0

mkdir -p "$tmp/data" "$tmp/protected"
if sh "$project/scripts/backup-n8n.sh" "$tmp/data" "$tmp/protected" --i-stopped-n8n >/dev/null 2>&1; then
  echo "Expected protected-destination attestation requirement." >&2; exit 1
fi
assertions=$((assertions + 1))

if sh "$project/scripts/backup-n8n.sh" "$tmp/data" "$tmp/data" --i-stopped-n8n --i-confirm-backup-destination-protected >/dev/null 2>&1; then
  echo "Expected backup source-equals-destination rejection." >&2; exit 1
fi
assertions=$((assertions + 1))

mkdir -p "$tmp/bin"
cat > "$tmp/bin/lsof" <<'EOF'
#!/bin/sh
printf '%s\n' "${LSOF_FIXTURE:-}"
exit "${LSOF_EXIT:-0}"
EOF
chmod +x "$tmp/bin/lsof"
PATH="$tmp/bin:$PATH"
export PATH

if [ "$(LSOF_FIXTURE='' LSOF_EXIT=1 sh "$project/scripts/assert-loopback-listener.sh" 45678)" != none ]; then
  echo "Expected empty listener fixture to return none." >&2; exit 1
fi
assertions=$((assertions + 1))

loopback_fixture='COMMAND PID USER FD TYPE DEVICE SIZE/OFF NODE NAME
n8n 123 user 12u IPv4 0x 0t0 TCP 127.0.0.1:45678 (LISTEN)'
result=$(LSOF_FIXTURE="$loopback_fixture" LSOF_EXIT=0 sh "$project/scripts/assert-loopback-listener.sh" 45678)
case "$result" in *127.0.0.1:45678*) ;; *) echo "Loopback listener fixture was not accepted." >&2; exit 1;; esac
assertions=$((assertions + 1))

wildcard_fixture='COMMAND PID USER FD TYPE DEVICE SIZE/OFF NODE NAME
n8n 123 user 12u IPv4 0x 0t0 TCP *:45678 (LISTEN)'
if LSOF_FIXTURE="$wildcard_fixture" LSOF_EXIT=0 sh "$project/scripts/assert-loopback-listener.sh" 45678 >/dev/null 2>&1; then
  echo "Expected wildcard listener fixture rejection." >&2; exit 1
fi
assertions=$((assertions + 1))

if ! grep -q 'N8N_LISTEN_ADDRESS=127.0.0.1' "$project/scripts/start-n8n.sh" || ! grep -q 'N8N_CONCURRENCY_PRODUCTION_LIMIT=1' "$project/scripts/start-n8n.sh"; then
  echo "Startup script does not force loopback binding and serialized production execution." >&2; exit 1
fi
assertions=$((assertions + 1))
echo "PASS $assertions macOS shell operations safety fixture assertions."
