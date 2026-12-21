#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# seedrestore.sh — reset the demo database to a snapshot made by seeddump.sh.
#
# Reloads the platform database from the 'latest' dump (or a timestamp you
# pass), wiping anything created since. The dump drops and recreates tables
# (mysqldump default), so the database itself is kept and no super-user is
# needed. Only run it against a demo instance, never against real patient data.
#
# Env:
#   PLATFORM_DB                   database name (default clinic_platform)
#   DB_HOST / DB_PORT             server (default 127.0.0.1 / 3306)
#   PLATFORM_USER / PLATFORM_PASS credentials (fall back to DB_USER / DB_PASS)
#   OUT_DIR                       snapshot dir (default ./demo-snapshots)
# Arg:  optional snapshot stamp (e.g. 20260718-201500); defaults to 'latest'.
#
# Usage:
#   PLATFORM_USER=clinic_platform PLATFORM_PASS='...' DB_PORT=3307 ./scripts/seedrestore.sh
# ---------------------------------------------------------------------------
set -euo pipefail

PLATFORM_DB="${PLATFORM_DB:-clinic_platform}"
DB_HOST="${DB_HOST:-127.0.0.1}"
DB_PORT="${DB_PORT:-3306}"
PLATFORM_USER="${PLATFORM_USER:-${DB_USER:-root}}"
PLATFORM_PASS="${PLATFORM_PASS:-${DB_PASS:-}}"
OUT_DIR="${OUT_DIR:-./demo-snapshots}"
STAMP="${1:-latest}"

platform_sql="$OUT_DIR/platform-$STAMP.sql"
[ -f "$platform_sql" ] || { echo "missing $platform_sql" >&2; exit 1; }

echo "!! Reloads '$PLATFORM_DB' from snapshot '$STAMP' (drops and recreates its tables)."
read -r -p "Type 'yes' to continue: " confirm
[ "$confirm" = "yes" ] || { echo "aborted."; exit 1; }

args=(-h "$DB_HOST" -P "$DB_PORT" -u "$PLATFORM_USER")
[ -n "$PLATFORM_PASS" ] && args+=("-p$PLATFORM_PASS")

echo "· restoring $PLATFORM_DB…"
mysql "${args[@]}" "$PLATFORM_DB" < "$platform_sql"

echo "✓ restored from snapshot '$STAMP'. Run: pm2 restart clinic-platform"
