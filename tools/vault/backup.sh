#!/usr/bin/env bash
# Back up the Vault data volume to a file outside git (SP-99).
# The volume is named <folder>_vault-data; check with: docker volume ls
set -euo pipefail

VOLUME="${VAULT_VOLUME:-vault_vault-data}"
DEST="${BACKUP_DIR:-$HOME/shiftpay-vault-backups}"
STAMP="$(date +%Y%m%d-%H%M%S)"

mkdir -p "$DEST"
docker run --rm \
  -v "$VOLUME":/data:ro \
  -v "$DEST":/backup \
  alpine tar czf "/backup/vault-data-$STAMP.tgz" -C /data .

echo "Backup written to $DEST/vault-data-$STAMP.tgz"