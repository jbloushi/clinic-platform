# Database mode (no OpenEMR)

`DATA_PROVIDER=database` keeps patients, doctors, appointments and the clinical record in the
platform's own MariaDB (`Emr*` tables) instead of OpenEMR. Everything else — booking policies,
payments, WhatsApp, calendar sync, Civil ID — is unchanged. Choices: `database` | `openemr` | `mock`
(unset = `mock` if `USE_MOCK_DATA=true`, otherwise `openemr`).

## What is stored
Facilities, doctors, patients (with a medical record number), appointments, visits (a visit is
**signed** when the doctor signs the consult; a prescription becomes a medication on the chart),
problems, allergies, medications, vitals and document records. Doctor availability, services,
prices and branches use the same platform tables as always.

## Fresh setup (new database)
```bash
cd app
# .env / .env.local: ADAPTER_DATABASE_URL=…  DATA_PROVIDER=database  USE_MOCK_DATA=false
npm run setup:database     # migrate, staff + services, demo clinic, branches, offerings
npm run build && pm2 restart clinic-web
```
`seed:clinic` creates the Hawally and Jahra facilities, six demo doctors, six patients, today's
appointments and some chart history. **Demo data only** — for a real clinic add doctors and
patients through Ops instead and skip it. Demo staff logins (password `demo1234`) are created by
the staff seed: `doctor@clinic.local` is linked to Dr Omar Haddad.

## Existing aaPanel database (built with `db push`)
`setup:database` uses `migrate deploy`, which that database can't run. Instead:
```bash
npx prisma db push && npm run post-deploy
npm run seed:clinic && npm run backfill:reference && npm run backfill:offerings && npm run seed:offerings
```
then set `DATA_PROVIDER=database`, restart. OpenEMR is no longer contacted, and the `OPENEMR_*`
settings can stay empty. Existing OpenEMR data is **not** migrated (there is no importer).

## Not done yet (later phases)
- Signed notes are stamped but not yet enforced as read-only; corrections as addenda.
- No audit trail of who viewed a chart; no per-role chart access beyond the existing portals.
- No document upload, patient merge or patient data export.
- No backup/restore runbook specific to clinical data — take regular `mysqldump`s meanwhile.
