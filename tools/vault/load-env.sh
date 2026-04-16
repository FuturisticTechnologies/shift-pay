#!/usr/bin/env bash
# Write the disbursal API env file from Vault on the host (SP-99).
# Only JWT_SECRET is written. Nothing is printed.
set -euo pipefail

VAULT_PATH="${VAULT_PATH:-secret/shiftpay}"
ENV_FILE="${ENV_FILE:-/etc/shiftpay/disbursal.env}"
TOKEN_FILE="${TOKEN_FILE:-/etc/shiftpay/vault-token}"

: "${VAULT_ADDR:?Set VAULT_ADDR, e.g. }"
command -v vault >/dev/null 2>&1 || { echo "vault CLI not found." >&2; exit 1; }
command -v python3 >/dev/null 2>&1 || { echo "python3 not found." >&2; exit 1; }

export VAULT_TOKEN="$(cat "$TOKEN_FILE")"
umask 077
TMP="$(mktemp "$(dirname "$ENV_FILE")/.disbursal.env.XXXXXX")"
trap 'rm -f "$TMP"' EXIT



vault kv get -format=json "$VAULT_PATH" | python3 -c '
import json, sys
data = json.load(sys.stdin)["data"]["data"]
print("JWT_SECRET=" + data["JWT_SECRET"])' > "$TMP"

mv "$TMP" "$ENV_FILE"
trap - EXIT
echo "Wrote JWT_SECRET to $ENV_FILE. Value not shown."