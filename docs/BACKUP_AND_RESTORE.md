# Backup and restore

In database mode the clinical record lives in two places, and **both** must be backed up together:

| What | Where | Notes |
|---|---|---|
| Everything structured — patients, visits, addenda, history, bookings, payments, audit and chart-access logs | the MariaDB database `clinic_platform` | |
| Uploaded chart documents (PDF/JPEG/PNG) | `DOCUMENT_STORAGE_DIR` (e.g. `/www/clinic-documents`) | The database only stores each file's name and SHA-256. |
| `CALENDAR_TOKEN_ENCRYPTION_KEY` (in `app/.env.local`) | one line in a file | **Without it, saved Civil IDs and calendar connections are unreadable even from a perfect backup.** Keep it in a password manager, not only on the server. |

`scripts/backup.sh` captures the first two in one run; the key you store yourself, once.

## What the scripts do

```bash
cd /www/wwwroot/clinic-app/app
./scripts/backup.sh                         # or: npm run backup
```

Creates, in `BACKUP_DIR` (default `~/clinic-backups`, mode 700):

- `clinic-<stamp>.sql.gz` — full database dump, taken with `--single-transaction` (consistent, site stays up)
- `clinic-<stamp>-documents.tar.gz` — the documents folder
- `clinic-<stamp>.manifest` — row counts of the key tables at backup time
- `clinic-<stamp>.sha256` — checksums of the three files above

It refuses to keep a dump that is nearly empty or didn't finish cleanly, deletes sets older than
`RETENTION_DAYS` (14), and exits non-zero on any problem. The database password is passed through
`MYSQL_PWD`, never on the command line. It reads `ADAPTER_DATABASE_URL` and `DOCUMENT_STORAGE_DIR` from
`app/.env` / `app/.env.local`; on aaPanel use `DUMP_CMD=mysqldump` / `MYSQL_CMD=mysql` (the defaults) or
`mariadb-dump` / `mariadb` if that is what's installed.

### Schedule it (aaPanel → Cron, or `crontab -e`)

```cron
30 2 * * *  cd /www/wwwroot/clinic-app/app && ./scripts/backup.sh >> ~/clinic-backups/backup.log 2>&1
```

Nightly at 02:30 Kuwait time (set the server timezone to `Asia/Kuwait`). In aaPanel, add a *Shell script*
task and enable its failure notification so a failed backup is not silent.

### Keep a copy off the server

A backup on the same disk dies with the disk. Pick one and run it after the backup (aaPanel can also
upload to S3-compatible storage / Google Drive from its Cron page):

```bash
rsync -a --delete-after ~/clinic-backups/ backup-user@other-host:/srv/clinic-backups/
# or: rclone sync ~/clinic-backups remote:clinic-backups
```

Backups contain patient data. Encrypt the off-site copy (for example `rclone crypt`, or an encrypted
bucket) and limit who can read it.

## Restore drill — do this once now, then monthly

A backup you have never restored is a hope, not a backup. The drill loads the newest backup into a
**scratch database** and temp folder (the live site is untouched), then checks that every table's row
count matches the manifest and every document file exists with the SHA-256 recorded at upload.

```bash
./scripts/restore.sh ~/clinic-backups/clinic-20261220-023000      # or: npm run restore:drill -- <set>
```

Expected ending: `RESTORE CHECK PASSED — database and documents match the backup.` Any `BAD` line or
`RESTORE CHECK FAILED` means the backup is not good — fix it today, not on the day you need it.
The database user needs `CREATE`/`DROP` on `clinic_platform_restore_check`; if it can't, create that
empty database once yourself as root and grant the app user access.

Tested on the project's own local MariaDB: a backup set restored with all counts matching, a document
altered after backup was flagged, a corrupted backup file failed the checksum, and a live restore
returned deleted rows and documents.

## Real restore (disaster)

1. Stop the site: `pm2 stop clinic-web`.
2. Pick the backup set (the newest one that passes the drill; checksums are verified first).
3. Restore over the live database and documents:

```bash
CONFIRM_RESTORE_LIVE=clinic_platform ./scripts/restore.sh ~/clinic-backups/clinic-<stamp> --live
```

   The variable must equal the database name — it exists so a stray command cannot overwrite live data.
   The current documents folder is moved to `…before-restore-<time>`, not deleted.
4. If this is a **new server**, first install the app, put the same `app/.env` / `.env.local` in place
   (including the same `CALENDAR_TOKEN_ENCRYPTION_KEY` and `DOCUMENT_STORAGE_DIR`), and create the empty
   database and user.
5. `pm2 start clinic-web`, then open `/api/health` (expect `ok: true`) and open one patient's chart and
   one document.
6. Everything created after the backup is gone. Bookings made since then can be recovered from Chatwoot /
   WhatsApp history and payment records at the bank; tell reception which time window to re-check.

## Limits to know about

- Recovery point = the last backup (up to 24 h of data with a nightly schedule). If that is too much for
  the clinic, run it every few hours or enable MariaDB binary logging with point-in-time recovery.
- Backups aren't encrypted by the script; protect the folder and the off-site copy.
- Restoring a dump from an older schema onto newer code: run `npx prisma db push` and `npm run post-deploy`
  afterwards.
