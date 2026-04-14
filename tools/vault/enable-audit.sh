#!/usr/bin/env bash
# Turn on Vault's file audit log so every secret read and write is recorded (SP-99).
# Run once, as an admin token, after the Vault server is up.
#
# The audit log holds request metadata, and Vault hashes secret values in it.
# Keep it on the Vault host, not in the repo.
set -euo pipefail

: "${VAULT_ADDR:?Set VAULT_ADDR}"
: "${VAULT_TOKEN:?Set VAULT_TOKEN to an admin token}"

AUDIT_FILE="${AUDIT_FILE:-/vault/logs/audit.log}"

if vault audit list -format=json | python3 -c 'import json,sys; sys.exit(0 if "file/" in json.load(sys.stdin) else 1)'; then
  echo "A file audit device is already enabled."
  exit 0
fi

vault audit enable file file_path="$AUDIT_FILE"
echo "Audit log enabled at $AUDIT_FILE inside the Vault container."