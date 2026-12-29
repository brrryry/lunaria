#!/usr/bin/env bash
# ==============================================================================
# Lunaria PostgreSQL Restore & Verification Script (NAS)
#
# Modes:
#   --verify <dump_file>
#       Verifies archive integrity using pg_restore --list (read-only).
#   --test-db <dump_file> [temp_db_name]
#       Restores into a disposable temporary database, prints row counts, and
#       drops the temporary database. Zero impact on production.
#   --production <dump_file> --confirm-production-restore
#       Restores directly into DATABASE_URL (destructive).
# ==============================================================================

set -euo pipefail

ENV_FILE="${ENV_FILE:-/volume1/docker/stacks/lunaria/.env}"
PG_CONTAINER="${PG_CONTAINER:-postgres}"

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

MODE="${1:-}"
DUMP_FILE="${2:-}"

if [ -z "$MODE" ] || [ -z "$DUMP_FILE" ]; then
  echo "Usage:"
  echo "  $0 --verify <dump_file>"
  echo "  $0 --test-db <dump_file> [temp_db_name]"
  echo "  $0 --production <dump_file> --confirm-production-restore"
  exit 1
fi

if [ ! -f "$DUMP_FILE" ]; then
  echo "❌ Error: Dump file not found: ${DUMP_FILE}" >&2
  exit 1
fi

case "$MODE" in
  --verify)
    echo "🔍 Verifying dump archive: ${DUMP_FILE}..."
    docker exec -i "$PG_CONTAINER" pg_restore --list < "$DUMP_FILE" | head -n 30
    echo "✅ Archive verified."
    ;;

  --test-db)
    TEMP_DB="${3:-lunaria_restore_test_$(date +%s)}"
    if ! [[ "$TEMP_DB" =~ ^[a-zA-Z0-9_]+$ ]]; then
      echo "❌ Error: Invalid temporary database name '${TEMP_DB}'." >&2
      exit 1
    fi
    ADMIN_URL="$(printf '%s' "$DATABASE_URL" | sed -E 's|/[^/?]+(\?.*)?$|/postgres\1|')"
    TEST_URL="$(printf '%s' "$DATABASE_URL" | sed -E "s|/[^/?]+(\?.*)?$|/${TEMP_DB}\1|")"

    cleanup_temp_db() {
      docker exec "$PG_CONTAINER" psql "$ADMIN_URL" -c "DROP DATABASE IF EXISTS \"${TEMP_DB}\";" >/dev/null 2>&1 || true
    }
    trap cleanup_temp_db EXIT

    echo "🧪 Creating temporary database '${TEMP_DB}'..."
    docker exec "$PG_CONTAINER" psql "$ADMIN_URL" -c "CREATE DATABASE \"${TEMP_DB}\";"

    echo "📥 Restoring ${DUMP_FILE} into '${TEMP_DB}'..."
    docker exec -i "$PG_CONTAINER" pg_restore --no-owner --no-privileges -d "$TEST_URL" < "$DUMP_FILE"

    echo "📊 Verifying restored row counts:"
    docker exec "$PG_CONTAINER" psql "$TEST_URL" -c "
      SELECT 'users' AS table_name, COUNT(*) FROM users
      UNION ALL SELECT 'accounts', COUNT(*) FROM accounts
      UNION ALL SELECT 'transactions', COUNT(*) FROM transactions
      UNION ALL SELECT 'category_budgets', COUNT(*) FROM category_budgets
      UNION ALL SELECT 'goals', COUNT(*) FROM goals;
    "
    echo "✅ Test restore succeeded cleanly."
    ;;

  --production)
    CONFIRM="${3:-}"
    if [ "$CONFIRM" != "--confirm-production-restore" ]; then
      echo "❌ Refusing production restore without --confirm-production-restore flag." >&2
      exit 1
    fi
    echo "⚠️  Restoring ${DUMP_FILE} into production DATABASE_URL..."
    docker exec -i "$PG_CONTAINER" pg_restore --clean --if-exists --no-owner --no-privileges -d "$DATABASE_URL" < "$DUMP_FILE"
    echo "✅ Production restore complete."
    ;;

  *)
    echo "❌ Unknown mode: ${MODE}" >&2
    exit 1
    ;;
esac
