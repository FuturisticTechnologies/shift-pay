#!/usr/bin/env bash
# Nightly logical backup of the ShiftPay database through the single endpoint (SP-100).
# Schedule it with cron or a systemd timer on a host that is NOT a database node.
# Backups contain pay data: keep BACKUP_DIR readable only by the backup user,
# and copy them off-site encrypted.
set -euo pipefail

: "${DB_HOST:?Set DB_HOST to the HAProxy host}"
: "${DB_USER:?Set DB_USER to a read-only backup role}"
: "${PGPASSWORD:?Set PGPASSWORD from Vault}"
export PGPASSWORD

BACKUP_DIR="${BACKUP_DIR:-/var/backups/shiftpay-db}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"

umask 077
mkdir -p "$BACKUP_DIR"
OUT="$BACKUP_DIR/shiftpay-$(date -u +%Y%m%dT%H%M%SZ).dump"

pg_dump -h "$DB_HOST" -p 5432 -U "$DB_USER" -d shiftpay -Fc -f "$OUT"

# A dump that cannot be listed is not a backup. Fail loudly, and keep the old ones.
pg_restore --list "$OUT" >/dev/null

find "$BACKUP_DIR" -name 'shiftpay-*.dump' -mtime +"$RETENTION_DAYS" -delete
echo "Backup written and verified: $OUT"