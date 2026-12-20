#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# restore.sh — restore a backup made by backup.sh, and prove it is complete.
#
#   ./scripts/restore.sh <backup-set>                 # DRILL (safe): into a scratch database + temp folder
#   ./scripts/restore.sh <backup-set> --live          # REAL restore over the live database and documents
#
# <backup-set> is the path without extension, e.g. ~/clinic-backups/clinic-20261220-101500
#
# The drill never touches the live database or documents: it loads the dump into
# "<db>_restore_check", unpacks the documents into a temp folder, then runs
# verify-restore.ts, which compares row counts with the manifest and checks every
# document file exists with the right SHA-256. Do this drill monthly.
#
# --live additionally needs  CONFIRM_RESTORE_LIVE=<database name>  in the environment, and the
# app stopped first (pm2 stop clinic-web). The current documents folder is moved aside, not deleted.
# Same settings as backup.sh (see its header).
# ---------------------------------------------------------------------------
set -euo pipefail
cd "$(dirname "$0")/.."

SET="${1:-}"; MODE="${2:-drill}"
[ -n "$SET" ] || { sed -n '2,17p' "$0"; exit 1; }
[ -f "$SET.sql.gz" ] && [ -f "$SET-documents.tar.gz" ] && [ -f "$SET.manifest" ] || { echo "Incomplete backup set: need $SET.sql.gz, $SET-documents.tar.gz, $SET.manifest"; exit 1; }

# shellcheck source=scripts/lib-db.sh
. ./scripts/lib-db.sh
load_db_settings

echo "==> Checking checksums"
( cd "$(dirname "$SET")" && sha256sum -c "$(basename "$SET").sha256" )

if [ "$MODE" = "--live" ]; then
  [ "${CONFIRM_RESTORE_LIVE:-}" = "$DB_NAME" ] || { echo "Refusing: this overwrites the LIVE database '$DB_NAME'. Stop the app, then re-run with CONFIRM_RESTORE_LIVE=$DB_NAME"; exit 1; }
  TARGET_DB="$DB_NAME"
  DOCS_TARGET="${DOCUMENT_STORAGE_DIR:-./storage/documents}"
  if [ -d "$DOCS_TARGET" ] && [ -n "$(ls -A "$DOCS_TARGET" 2>/dev/null)" ]; then
    ASIDE="$DOCS_TARGET.before-restore-$(date +%Y%m%d-%H%M%S)"
    echo "==> Moving current documents aside to $ASIDE"
    mv "$DOCS_TARGET" "$ASIDE"
  fi
  mkdir -p "$DOCS_TARGET"
else
  [ "$MODE" = "drill" ] || { echo "Unknown option '$MODE' (use --live or nothing)"; exit 1; }
  TARGET_DB="${DB_NAME}_restore_check"
  DOCS_TARGET="$(mktemp -d)"
  echo "==> Drill: loading into scratch database $TARGET_DB (live '$DB_NAME' is not touched)"
  run_sql -e "DROP DATABASE IF EXISTS \`$TARGET_DB\`; CREATE DATABASE \`$TARGET_DB\` CHARACTER SET utf8mb4;"
fi

echo "==> Loading database dump into $TARGET_DB"
zcat "$SET.sql.gz" | run_sql --default-character-set=utf8mb4 "$TARGET_DB"

echo "==> Unpacking documents into $DOCS_TARGET"
tar -C "$DOCS_TARGET" -xzf "$SET-documents.tar.gz"

echo "==> Verifying"
VERIFY_DB="$TARGET_DB" VERIFY_DOCS_DIR="$DOCS_TARGET" VERIFY_MANIFEST="$SET.manifest" \
  VERIFY_DB_HOST="$DB_HOST" VERIFY_DB_PORT="${VERIFY_DB_PORT:-$DB_PORT}" VERIFY_DB_USER="$DB_USER" VERIFY_DB_PASS="$DB_PASS" \
  npx tsx scripts/verify-restore.ts && status=0 || status=$?

if [ "$MODE" != "--live" ]; then
  run_sql -e "DROP DATABASE IF EXISTS \`$TARGET_DB\`;"
  rm -rf "$DOCS_TARGET"
  echo "Drill finished; scratch database and temp folder removed."
else
  echo "Live restore finished. Start the app (pm2 start clinic-web) and open /api/health."
fi
exit $status
