#!/usr/bin/env bash
# Switch traffic back to the previous slot and make sure it is healthy (SP-98).
# Run by the deploy workflow when the post-deploy smoke test fails.
set -euo pipefail

STATE=/var/lib/shiftpay/active-slot
UPSTREAM_FILE=/etc/nginx/shiftpay-upstream.conf

CURRENT="$(cat "$STATE")"
if [ "$CURRENT" = "a" ]; then PREV=b; PREV_PORT=8082; else PREV=a; PREV_PORT=8081; fi

if ! docker inspect "disbursal-$PREV" >/dev/null 2>&1; then
  echo "No previous slot ($PREV) exists; cannot roll back." >&2
  exit 1
fi

docker start "disbursal-$PREV" >/dev/null

for i in $(seq 1 30); do
  status="$(docker inspect -f '{{.State.Health.Status}}' "disbursal-$PREV" 2>/dev/null || echo starting)"
  [ "$status" = "healthy" ] && break
  if [ "$i" -eq 30 ]; then
    echo "Previous slot $PREV did not become healthy." >&2
    exit 1
  fi
  sleep 5
done

echo "server 127.0.0.1:$PREV_PORT;" | sudo tee "$UPSTREAM_FILE" >/dev/null
sudo nginx -t >/dev/null
sudo nginx -s reload
echo "$PREV" > "$STATE"

docker stop "disbursal-$CURRENT" >/dev/null || true
echo "Rolled back to slot $PREV on port $PREV_PORT."