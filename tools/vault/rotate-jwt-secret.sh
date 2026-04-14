#!/usr/bin/env bash
# Rotate the ShiftPay JWT signing secret in Vault (SP-99).
#
# Writes a new KV v2 version of JWT_SECRET and leaves the other keys alone.
# The value is never printed. Rotation invalidates every token signed with the
# old key, so redeploy the disbursal API straight after.
set -euo pipefail

VAULT_PATH="${VAULT_PATH:-secret/shiftpay}"
: "${VAULT_ADDR:?Set VAULT_ADDR, e.g. http://127.0.0.1:8200}"
: "${VAULT_TOKEN:?Set VAULT_TOKEN to your own token}"

command -v vault >/dev/null 2>&1 || { echo "vault CLI not found on PATH." >&2; exit 1; }
command -v openssl >/dev/null 2>&1 || { echo "openssl not found on PATH." >&2; exit 1; }

umask 077
TMP="$(mktemp)"
trap 'rm -f "$TMP"' EXIT

# 48 random bytes, base64: 64 characters, well above the 32-character minimum.
openssl rand -base64 48 | tr -d '\n' > "$TMP"

vault kv patch "$VAULT_PATH" JWT_SECRET=@"$TMP" >/dev/null

echo "JWT_SECRET rotated at $VAULT_PATH (new version). Value not shown."
echo "Next: bash tools/vault/load-env.sh, then redeploy the disbursal API."