#!/usr/bin/env bash
# ==============================================================================
# Lunaria PostgreSQL Backup Script (NAS)
#
# Creates a compressed custom-format pg_dump, verifies integrity with
# pg_restore --list, atomically promotes the dump, and prunes old backups.
#
# Usage:
#   bash scripts/backup-nas-db.sh
#
# Environment overrides:
#   ENV_FILE=/volume1/docker/stacks/lunaria/.env
#   BACKUP_DIR=/volume1/docker/stacks/lunaria/backups
#   PG_CONTAINER=postgres
#   RETENTION_DAYS=14
# ==============================================================================

set -euo pipefail

ENV_FILE="${ENV_FILE:-/volume1/docker/stacks/lunaria/.env}"
BACKUP_DIR="${BACKUP_DIR:-/volume1/docker/stacks/lunaria/backups}"
PG_CONTAINER="${PG_CONTAINER:-postgres}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"

if [ -f "$ENV_FILE" ]; then
  set -a
  # shellcheck disable=SC1090
  source "$ENV_FILE"
  set +a
fi

if [ -z "${DATABASE_URL:-}" ]; then
  echo "❌ Error: DATABASE_URL is not set (checked ${ENV_FILE})." >&2
  exit 1
fi

mkdir -p "$BACKUP_DIR"

TIMESTAMP="$(date +%Y-%m-%d_%H%M%S)"
FINAL_FILE="${BACKUP_DIR}/lunaria-${TIMESTAMP}.dump"
TMP_FILE="${BACKUP_DIR}/.lunaria-${TIMESTAMP}.dump.tmp"

send_failure_alert() {
  local exit_code=$?
  rm -f "$TMP_FILE"
  if [ "$exit_code" -ne 0 ] && [ -n "${OPS_ALERT_WEBHOOK_URL:-}" ]; then
    local msg="Lunaria PostgreSQL backup failed on $(hostname) with exit code ${exit_code}."
    if [[ "$OPS_ALERT_WEBHOOK_URL" == *"discord.com/api/webhooks"* ]] || [[ "$OPS_ALERT_WEBHOOK_URL" == *"discordapp.com/api/webhooks"* ]]; then
      curl -fsS -X POST -H "Content-Type: application/json" \
        -d "{\"content\":\"[lunaria-backup] ${msg}\"}" \
        "$OPS_ALERT_WEBHOOK_URL" >/dev/null 2>&1 || true
    elif [[ "$OPS_ALERT_WEBHOOK_URL" == *"hooks.slack.com"* ]]; then
      curl -fsS -X POST -H "Content-Type: application/json" \
        -d "{\"text\":\"[lunaria-backup] ${msg}\"}" \
        "$OPS_ALERT_WEBHOOK_URL" >/dev/null 2>&1 || true
    else
      curl -fsS -X POST -H "Content-Type: application/json" \
        -d "{\"service\":\"lunaria-backup\",\"severity\":\"error\",\"title\":\"Database Backup Failed\",\"message\":\"${msg}\"}" \
        "$OPS_ALERT_WEBHOOK_URL" >/dev/null 2>&1 || true
    fi
  fi
}
trap send_failure_alert EXIT

echo "📦 Creating PostgreSQL backup from container '${PG_CONTAINER}'..."
docker exec "$PG_CONTAINER" pg_dump "$DATABASE_URL" --format=custom --compress=9 > "$TMP_FILE"

if [ ! -s "$TMP_FILE" ]; then
  echo "❌ Error: Backup file is empty." >&2
  exit 1
fi

echo "🔍 Verifying dump archive with pg_restore --list..."
docker exec -i "$PG_CONTAINER" pg_restore --list < "$TMP_FILE" >/dev/null

mv "$TMP_FILE" "$FINAL_FILE"
chmod 600 "$FINAL_FILE"

SIZE_HUMAN="$(du -h "$FINAL_FILE" | cut -f1)"
echo "✅ Backup created and verified: ${FINAL_FILE} (${SIZE_HUMAN})"

echo "🧹 Pruning backups older than ${RETENTION_DAYS} days in ${BACKUP_DIR}..."
find "$BACKUP_DIR" -maxdepth 1 -type f -name 'lunaria-*.dump' -mtime +"$RETENTION_DAYS" -delete
