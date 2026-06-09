#!/usr/bin/env bash
# Test failover through the single database endpoint (SP-100).
# With no flags it only reports the current primary. It moves the live primary
# only when CONFIRM=yes is set.
#
#   DB_HOST=<haproxy-host> DB_USER=shiftpay PGPASSWORD=... \
#   PATRONI_USER=patroni PATRONI_PASSWORD=... bash deploy/db/test-failover.sh
#   CONFIRM=yes ... bash deploy/db/test-failover.sh
set -euo pipefail

: "${DB_HOST:?Set DB_HOST to the HAProxy host}"
: "${DB_USER:?Set DB_USER}"
: "${PGPASSWORD:?Set PGPASSWORD from Vault}"
: "${PATRONI_USER:?Set PATRONI_USER}"
: "${PATRONI_PASSWORD:?Set PATRONI_PASSWORD from Vault}"
export PGPASSWORD

PATRONI_NODES="${PATRONI_NODES:-10.0.0.11 10.0.0.12 10.0.0.13}"

query() {
  psql -h "$DB_HOST" -p 5432 -U "$DB_USER" -d shiftpay -tAc "select inet_server_addr();" 2>/dev/null || true
}

before="$(query)"
[ -n "$before" ] || { echo "Cannot reach the database through $DB_HOST:5432." >&2; exit 1; }
echo "Primary before: $before"

if [ "${CONFIRM:-}" != "yes" ]; then
  echo "Dry run. Set CONFIRM=yes to trigger a planned switchover."
  exit 0
fi

# Find the current leader through Patroni: only the primary answers /primary with 200.
leader=""
for node in $PATRONI_NODES; do
  if curl -fsS -u "$PATRONI_USER:$PATRONI_PASSWORD" "http://$node:8008/primary" >/dev/null 2>&1; then leader="$node"; break; fi
done
[ -n "$leader" ] || { echo "No primary found through Patroni." >&2; exit 1; }

curl -fsS -u "$PATRONI_USER:$PATRONI_PASSWORD" -X POST "http://$leader:8008/switchover" \
  -H 'Content-Type: application/json' -d "{\"leader\":\"$leader\"}" >/dev/null
echo "Switchover requested from $leader. Waiting for the endpoint to follow the new primary."

for _ in $(seq 1 30); do
  sleep 2
  after="$(query)"
  if [ -n "$after" ] && [ "$after" != "$before" ]; then
    echo "Failover OK: $before -> $after"
    exit 0
  fi
done

echo "The endpoint did not reach a new primary within 60 seconds." >&2
exit 1