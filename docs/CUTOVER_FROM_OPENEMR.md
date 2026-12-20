# Cut-over: from OpenEMR to the platform's own database

For the aaPanel VPS that currently runs the platform against OpenEMR. **Nothing is migrated:** the
OpenEMR data on that server is demo data (confirmed), so the switch starts the clinic record fresh. If
that ever stops being true, stop — there is no importer (see "If you do have real data" below).

After this, the app no longer contacts OpenEMR; `OPENEMR_*` settings can be blank. The OpenEMR adapter
stays in the code (`DATA_PROVIDER=openemr`) so you can switch back, but data written in database mode
is not copied back to it.

> Do these on the VPS, on the branch that contains phases 1–4. The assistant that wrote this has no
> access to the server. Allow about 30 minutes; do it outside clinic hours.

## 1. Before you start

- [ ] Phases 1–3 reviewed on a demo copy first ([DATABASE_MODE.md](DATABASE_MODE.md)).
- [ ] You know the Ops admin login for the platform.
- [ ] A backup of the **current** database (OpenEMR mode has the old data):
      `mysqldump -u root -p --single-transaction clinic_platform | gzip > ~/before-cutover-$(date +%F).sql.gz`
      and note the running commit: `git rev-parse HEAD` — this is the rollback point.
- [ ] Decide the documents folder, outside the web root, owned by the app's user, mode 700:
      `sudo mkdir -p /www/clinic-documents && sudo chown <app-user>: /www/clinic-documents && sudo chmod 700 /www/clinic-documents`

## 2. Switch

```bash
cd /www/wwwroot/clinic-app/app
nano .env.local        # and mirror ADAPTER_DATABASE_URL in .env
```

Set / confirm:

```bash
DATA_PROVIDER=database
USE_MOCK_DATA=false
DOCUMENT_STORAGE_DIR=/www/clinic-documents
CALENDAR_TOKEN_ENCRYPTION_KEY=<already set; copy it into your password manager now>
# OPENEMR_* and OPENEMR_DB_URL may stay or be removed — they are not read in database mode
```

Then deploy (fetches the branch, installs, syncs the schema without data loss, builds, restarts):

```bash
./scripts/deploy-vps.sh claude/local-deployment-testing-d79b81    # or main, once PR #2 is merged
```

The VPS database was created with `prisma db push`, so **never** use `migrate deploy` there.

## 3. First data

Choose one:

**A. Demo / pilot** — two facilities, six demo doctors and patients so the site is usable immediately:

```bash
npm run seed:clinic && npm run backfill:reference && npm run backfill:offerings && npm run seed:offerings
```

**B. Real clinic** — start empty, then in Ops: *Branches* (link/create the facility), *Providers* (each
doctor), *Users* (staff accounts; for each doctor set **Linked specialist** so they can open their own
patients' charts), *Offerings* and *Booking policies*. Patients register themselves or are added by
reception.

Either way run once: `npm run post-deploy` (the deploy script already did) and make sure the cron
lines in [DEPLOY_KUWAIT_PROTOTYPE.md](DEPLOY_KUWAIT_PROTOTYPE.md) §5 are in place.

## 4. Go-live checklist

Open `https://<your-domain>/api/health` first: expect `"ok": true` and `"dataSource": "database"`.

- [ ] Ops → Settings shows *Data source: Platform database* and no OpenEMR card.
- [ ] Book as a visitor end to end (hold → code → pay → confirmed); the appointment appears in Ops → Calendar.
- [ ] Doctor login → Today → open the consult for that patient → sign the visit → it shows on the chart.
- [ ] Doctor opens a patient they have **no** appointment with → refusal page; Ops → Chart access log shows it.
- [ ] Upload a small PDF on a chart; download it; a reception user gets 403 on the same link.
- [ ] Add an addendum to the signed visit.
- [ ] Patient → Medical records → Export downloads a JSON file.
- [ ] **Backup runs and the restore drill passes** ([BACKUP_AND_RESTORE.md](BACKUP_AND_RESTORE.md)), and the nightly cron is scheduled. Do not take real patient data before this is green.
- [ ] `OTP_MODE` is not `mock` for real patients (mock accepts `123456` for anyone).
- [ ] Off-site backup copy configured; `CALENDAR_TOKEN_ENCRYPTION_KEY` saved outside the server.
- [ ] Staff told: signed visits are corrected with addenda, never edited.

## 5. Retiring OpenEMR

Leave the OpenEMR site and its database **untouched for at least two weeks** after the cut-over, then:

1. Take a last dump of the OpenEMR database and keep it with the other archives.
2. Remove its nginx site / aaPanel entry (note the OpenEMR domain was `clinic.mawthook.io` in the older
   runbook — decide the final domain for the platform before touching DNS).
3. Drop `OPENEMR_*` and `OPENEMR_DB_URL` from the env files.

## Rollback

```bash
cd /www/wwwroot/clinic-app/app
sed -i 's/^DATA_PROVIDER=.*/DATA_PROVIDER=openemr/' .env.local     # back to the old data source
pm2 restart clinic-web --update-env
```

This returns to OpenEMR **as it was**. Anything booked or charted in database mode since the cut-over
stays in the platform database and is not visible there; if you need it back, restore with
[BACKUP_AND_RESTORE.md](BACKUP_AND_RESTORE.md). To go back to the old code as well:
`git checkout <rollback commit> && npm ci && npm run build && pm2 restart clinic-web`.

## If you do have real data in OpenEMR

There is no importer. Do not run this cut-over; ask for a migration to be built first (patients,
appointments, encounters and documents mapped to the `Emr*` tables), tested on a copy and reconciled
against OpenEMR's own counts.
