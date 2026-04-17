#!/usr/bin/env bash
# Pre-deploy check that Vault is reachable, unsealed and holds the ShiftPay
# secret (SP-99). Prints key names only, never values.
set -euo pipefail

VAULT_PATH="${VAULT_PATH:-secret/shiftpay}"
: "${VAULT_ADDR:?Set VAULT_ADDR}"
if [ -z "${VAULT_TOKEN:-}" ] && [ -r /etc/shiftpay/vault-token ]; then
  VAULT_TOKEN="$(cat /etc/shiftpay/vault-token)"
  export VAULT_TOKEN

fi
: "${VAULT_TOKEN:?Set VAULT_TOKEN or create /etc/shiftpay/vault-token}"

fail() { echo "FAIL: $1" >&2; exit 1; }

command -v vault >/dev/null 2>&1 || fail "vault CLI not found on PATH"

sealed="$(vault status -format=json 2>/dev/null | python3 -c 'import json,sys; print(json.load(sys.stdin)["sealed"])' || echo error)"
[ "$sealed" = "False" ] || fail "Vault is sealed or unreachable at $VAULT_ADDR"

keys="$(vault kv get -format=json "$VAULT_PATH" 2>/dev/null | python3 -c '
import json, sys
data = json.load(sys.stdin)["data"]["data"]
print(" ".join(sorted(data)))' || true)"
[ -n "$keys" ] || fail "no secret readable at $VAULT_PATH"

for required in JWT_SECRET; do
  case " $keys " in
    *" $required "*) ;;
    *) fail "$required is missing from $VAULT_PATH" ;;
  esac
done

echo "OK: Vault is unsealed and $VAULT_PATH has all required keys: $keys"