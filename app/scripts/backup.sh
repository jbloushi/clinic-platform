#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# backup.sh — one consistent backup of the clinic's data:
#   1. the platform database (patients, visits, bookings, payments, audit …)  → clinic-<stamp>.sql.gz
#   2. the uploaded chart documents (DOCUMENT_STORAGE_DIR)                    → clinic-<stamp>-documents.tar.gz
#   3. row counts of the key tables, used later to prove a restore is complete → clinic-<stamp>.manifest
#   4. SHA-256 of all of the above                                            → clinic-<stamp>.sha256
# Old backups beyond RETENTION_DAYS are deleted. Exits non-zero on any problem,
# so cron/aaPanel can alert on it.
#
#   cd /www/wwwroot/clinic-app/app && ./scripts/backup.sh
#
# Settings (environment, or read from app/.env / app/.env.local):
#   ADAPTER_DATABASE_URL   mysql://user:pass@host:port/db    (required)
#   DOCUMENT_STORAGE_DIR   absolute path of uploaded documents (default ./storage/documents)
#   BACKUP_DIR             where backups go (default ~/clinic-backups) — keep a copy OFF this server too
#   RETENTION_DAYS         default 14
#   DUMP_CMD / MYSQL_CMD   client commands (default mysqldump / mysql; `mariadb-dump` / `mariadb` also work)
# The password is passed to the client through MYSQL_PWD, never on the command line.
# ---------------------------------------------------------------------------
set -euo pipefail
cd "$(dirname "$0")/.."

# shellcheck source=scripts/lib-db.sh
. ./scripts/lib-db.sh
load_db_settings

BACKUP_DIR="${BACKUP_DIR:-$HOME/clinic-backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
DOCS_DIR="${DOCUMENT_STORAGE_DIR:-./storage/documents}"
STAMP="$(date +%Y%m%d-%H%M%S)"
BASE="$BACKUP_DIR/clinic-$STAMP"

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR" 2>/dev/null || true
umask 077

echo "==> Dumping database $DB_NAME"
# --single-transaction: a consistent snapshot without locking the live site.
# --routines/--triggers: in case any are added later. No tablespaces: avoids needing the PROCESS privilege.
run_dump --single-transaction --quick --routines --triggers --no-tablespaces \
  --default-character-set=utf8mb4 "$DB_NAME" | gzip -9 > "$BASE.sql.gz"
# A dump that is nearly empty means it failed quietly (wrong credentials, wrong db).
size=$(wc -c < "$BASE.sql.gz")
if [ "$size" -lt 2000 ]; then echo "Dump is only $size bytes — refusing to keep it"; rm -f "$BASE.sql.gz"; exit 1; fi
gzip -t "$BASE.sql.gz"
zcat "$BASE.sql.gz" | tail -n 3 | grep -q "Dump completed" || { echo "Dump did not finish cleanly"; rm -f "$BASE.sql.gz"; exit 1; }

echo "==> Archiving documents from $DOCS_DIR"
if [ -d "$DOCS_DIR" ]; then
  tar -C "$DOCS_DIR" -czf "$BASE-documents.tar.gz" .
else
  echo "    (no documents folder yet — an empty archive is stored)"
  tmp="$(mktemp -d)"; tar -C "$tmp" -czf "$BASE-documents.tar.gz" .; rmdir "$tmp"
fi

echo "==> Recording row counts"
: > "$BASE.manifest"
for t in EmrPatient EmrAppointment EmrEncounter EmrEncounterAddendum EmrProblem EmrAllergy EmrMedication EmrVital \
         EmrDocument ChartAccessLog PatientIdentity StaffUser BookingHold Payment WalletTransaction AuditLog; do
  n=$(run_sql -N -e "SELECT COUNT(*) FROM \`$t\`" "$DB_NAME" 2>/dev/null || echo "")
  [ -n "$n" ] && echo "$t $n" >> "$BASE.manifest"
done
[ -s "$BASE.manifest" ] || { echo "Could not read row counts"; exit 1; }

echo "==> Checksums"
( cd "$BACKUP_DIR" && sha256sum "clinic-$STAMP.sql.gz" "clinic-$STAMP-documents.tar.gz" "clinic-$STAMP.manifest" > "clinic-$STAMP.sha256" )

echo "==> Removing backups older than $RETENTION_DAYS days"
find "$BACKUP_DIR" -maxdepth 1 -name 'clinic-*' -type f -mtime "+$RETENTION_DAYS" -print -delete

echo "OK  $BASE.*  ($(du -h "$BASE.sql.gz" | cut -f1) database, $(du -h "$BASE-documents.tar.gz" | cut -f1) documents)"
echo "Copy this set OFF the server too (another machine or storage bucket) — a backup on the same disk is not a backup."
