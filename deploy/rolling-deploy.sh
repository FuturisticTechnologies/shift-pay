#!/usr/bin/env bash
# Start the new image in the idle slot, wait for it to be healthy, then stop the old slot (SP-98).
# then stop (not remove) the old slot so rollback.sh can start it again
set -euo pipefail

IMAGE="$1"
ENV_FILE=/etc/shiftpay/disbursal.env
STATE=/var/lib/shiftpay/active-slot
UPSTREAM_FILE=/etc/nginx/shiftpay-upstream.conf
mkdir -p /var/lib/shiftpay

ACTIVE="$(cat "$STATE" 2>/dev/null || echo none)"
if [ "$ACTIVE" = "a" ]; then NEW=b; NEW_PORT=8082; OLD=a; else NEW=a; NEW_PORT=8081; OLD=b; fi

point_upstream() {
  local port="$1" previous
  previous="$(cat "$UPSTREAM_FILE" 2>/dev/null || true)"
  echo "server 127.0.0.1:$port;" | sudo tee "$UPSTREAM_FILE" >/dev/null
  if ! sudo nginx -t >/dev/null 2>&1 || ! sudo nginx -s reload; then
    echo "nginx rejected the new upstream; restoring the previous one." >&2
    if [ -n "$previous" ]; then
      echo "$previous" | sudo tee "$UPSTREAM_FILE" >/dev/null
    fi
    sudo nginx -s reload >/dev/null 2>&1 || true
    return 1
  fi
}

docker pull "$IMAGE"
docker rm -f "disbursal-$NEW" 2>/dev/null || true
dockerrun -d --name "disbursal-$NEW" -p "$NEW_PORT:8080" \
  --env-file "$ENV_FILE" --restart unless-stopped "$IMAGE"

for i in $(seq 1 30); do
  status="$(docker inspect -f '{{.State.Health.Status}}' "disbursal-$NEW" 2>/dev/null || echo starting)"
  [ "$status" = "healthy" ] && break
  if [ "$i" -eq 30 ]; then
    echo "New slot never became healthy; keeping the old one." >&2
    docker logs --tail 50 "disbursal-$NEW" >&2 || true
    docker rm -f "disbursal-$NEW"
    exit 1
  fi
  sleep 5
done

# TODO (decision needed): point the load balancer at $NEW_PORT here.
# Until that exists, traffic is not moved and this is NOT zero-downtime.
echo "$NEW" > "$STATE"
if docker ps -aq -f "name=disbursal-$OLD" | grep -q .; then
  docker stop "disbursal-$OLD" && docker rm "disbursal-$OLD"
fi
echo "Deployed $IMAGE to slot $NEW on port $NEW_PORT."