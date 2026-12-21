#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# seeddump.sh — snapshot the demo database for repeatable resets.
#
# Dumps the platform database (clinic_platform): patients, doctors, bookings,
# charts, services, policies, everything the app keeps. Restore it later with
# seedrestore.sh. For real patient data use `npm run backup` instead, which also
# covers uploaded documents and checks the result.
#
# Uses its own database user, so no MySQL super-user is needed. --no-tablespaces
# avoids the PROCESS privilege that MySQL 8 otherwise requires.
#
# Env:
#   PLATFORM_DB                   database name (default clinic_platform)
#   DB_HOST / DB_PORT             server (default 127.0.0.1 / 3306)
#   PLATFORM_USER / PLATFORM_PASS credentials (fall back to DB_USER / DB_PASS)
#   OUT_DIR                       output dir (default ./demo-snapshots)
#
# Usage:
#   PLATFORM_USER=clinic_platform PLATFORM_PASS='...' DB_PORT=3307 ./scripts/seeddump.sh
# ---------------------------------------------------------------------------
set -euo pipefail

PLATFORM_DB="${PLATFORM_DB:-clinic_platform}"
DB_HOST="${DB_HOST:-127.0.0.1}"
DB_PORT="${DB_PORT:-3306}"
PLATFORM_USER="${PLATFORM_USER:-${DB_USER:-root}}"
PLATFORM_PASS="${PLATFORM_PASS:-${DB_PASS:-}}"
OUT_DIR="${OUT_DIR:-./demo-snapshots}"

STAMP="$(date +%Y%m%d-%H%M%S)"
mkdir -p "$OUT_DIR"

args=(-h "$DB_HOST" -P "$DB_PORT" -u "$PLATFORM_USER" --single-transaction --no-tablespaces --routines)
[ -n "$PLATFORM_PASS" ] && args+=("-p$PLATFORM_PASS")

echo "· dumping $PLATFORM_DB as $PLATFORM_USER…"
mysqldump "${args[@]}" "$PLATFORM_DB" > "$OUT_DIR/platform-$STAMP.sql"

# Stable 'latest' pointer so restore doesn't need the timestamp.
cp -f "$OUT_DIR/platform-$STAMP.sql" "$OUT_DIR/platform-latest.sql"

echo "✓ snapshot written to $OUT_DIR (platform-$STAMP.sql; latest updated)"
echo "  NOTE: the dump contains patient data and password hashes — keep it out of git (demo-snapshots/ is gitignored)."
