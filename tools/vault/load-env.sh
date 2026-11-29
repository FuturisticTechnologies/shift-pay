#!/usr/bin/env bash
# Write the repo's .env from the ShiftPay secret in self-hosted Vault (SP-99).
#
#   export VAULT_ADDR=http://127.0.0.1:8200
#   export VAULT_TOKEN=...          # your own token; never commit it
#   bash tools/vault/load-env.sh
#
# The secret is a KV v2 entry at secret/shiftpay. Each key becomes one line in
# .env. .env is gitignored, and the file is created with owner-only permissions.
set -euo pipefail

VAULT_PATH="${VAULT_PATH:-secret/shiftpay}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
ENV_FILE="$ROOT/.env"

command -v vault >/dev/null 2>&1 || { echo "vault CLI not found on PATH." >&2; exit 1; }
command -v python3 >/dev/null 2>&1 || { echo "python3 not found on PATH." >&2; exit 1; }
[ -n "${VAULT_ADDR:-}" ] || { echo "Set VAULT_ADDR, e.g. http://127.0.0.1:8200" >&2; exit 1; }
[ -n "${VAULT_TOKEN:-}" ] || { echo "Set VAULT_TOKEN to your own token." >&2; exit 1; }

umask 077
TMP="$(mktemp)"
trap 'rm -f "$TMP"' EXIT

vault kv get -format=json "$VAULT_PATH" | python3 -c '
import json, sys
data = json.load(sys.stdin)["data"]["data"]
for key in sorted(data):
    value = str(data[key])
    if "\n" in value:
        sys.exit("refusing to write multi-line value for " + key)
    print(key + "=" + value)
' > "$TMP"

mv "$TMP" "$ENV_FILE"
echo "Wrote $(wc -l < "$ENV_FILE" | tr -d ' ') entries to .env (gitignored)."
