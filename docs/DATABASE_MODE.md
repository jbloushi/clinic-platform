# The clinic record (platform database)

`DATA_PROVIDER=database` (the default for a real install) keeps patients, doctors, appointments and the
clinical record in the platform's own MariaDB (`Emr*` tables), next to booking policies, payments,
WhatsApp, calendar sync and Civil ID. Choices: `database` | `mock` (demo data held in memory).
Unset means `mock` if `USE_MOCK_DATA=true`, otherwise `database`.

> The setup scripts (`npm run seed:clinic`, `backfill:*`, `seed:offerings`, `post-deploy`) read `app/.env.local`
> and then `app/.env`, like the app does, so `DATA_PROVIDER=database` only has to be in `.env.local`.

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
then set `DATA_PROVIDER=database` and restart. There is no importer for data from other systems.

## Chart safeguards (phase 2)
- **Signed visits are locked.** The app refuses to edit or delete a visit once it exists
  (`src/lib/db.ts`); corrections are dated **addenda** added from the doctor's patient chart →
  Encounters. Anyone with direct database access can still change rows, so restrict that access and
  keep backups.
- **Who can open a chart:** admins, and a doctor only for patients they have a non-cancelled
  appointment with (past, today or booked). Reception and finance see bookings and details, not
  charts. Signing a consult follows the same rule. Refusals show a clear page and are logged.
- **Chart access log:** every chart opened, patient details viewed in Ops, visit signed, addendum
  added and refused attempt is recorded *before* the chart is shown (if the log can't be written,
  the chart isn't shown). Admins read it at Ops → **Chart access log**, filterable per patient.
  Entries are never edited by the app.

## Chart tools (phase 3)
- **Documents.** Doctors (for their own patients) and admins upload PDF, JPEG or PNG files (max 10 MB)
  from the patient chart → Documents. The file type is checked from the file's own contents, files are
  stored under a generated name in `DOCUMENT_STORAGE_DIR`, and are served only through
  `/api/documents/<id>` — to the patient they belong to, an admin or the treating doctor — as downloads
  with `nosniff`. Views and uploads are in the chart access log. **Set `DOCUMENT_STORAGE_DIR` to an
  absolute path outside the web root (e.g. `/var/clinic-documents`) and include it in your backups**;
  the default `./storage/documents` is only for local testing.
- **Merge duplicates** (admin, Ops → patient → *Merge a duplicate*). Enter the duplicate's MRN, review
  what will move, confirm. Appointments, visits, history and documents move to the kept record, blank
  details are filled from the duplicate, and the duplicate is hidden (not deleted). Refused if both
  records have their own online account. Logged in the chart access log and the audit log.
- **Record export.** A patient downloads their own record from *Medical records*; an admin or the treating
  doctor downloads any patient's from the doctor chart. JSON: details, appointments, visits with
  addenda, problems, allergies, medications, vitals and document list (files are downloaded
  individually). Staff exports are logged.

## Backups and cut-over (phase 4)
- [BACKUP_AND_RESTORE.md](BACKUP_AND_RESTORE.md) — `npm run backup` (database + documents + checksums),
  a restore drill that proves a backup is complete, and a real restore. **Required before real patient data.**


## Chart entry and clinic tools (phase 5)
- **Chart entry.** A doctor treating the patient (or an admin) adds allergies, problems, medications and
  vitals from the patient chart, and can resolve a problem, stop a medication or remove an entry made in
  error (kept, marked inactive). An empty allergy list means *not recorded* until a clinician presses
  **Confirm no known allergies**; adding an allergy clears that confirmation. Every change is written to the
  chart access log first.
- **Orders.** Lab, imaging, follow-up and every prescription entered while signing a visit are saved
  (`ChartOrder`) and listed on the doctor's Prescriptions, Lab requests, Imaging and Follow-ups pages, and on
  the chart. A prescription can be printed.
- **Drafts.** An unsigned note is also kept on the server, so a doctor can continue on another device.
- **Patient details.** Reception and admins edit details after registration, including nationality,
  emergency contact and an insurance note.
- **Time off.** A doctor (or an admin) enters days away; slots on those days are not offered. Visits already
  booked are listed, not cancelled.
- **Reports** (admin and finance): visits by status, doctor and day, no-show rate, money collected and
  refunded (cash vs online), CSV export of counts.
- **Receipts and refunds.** A printable receipt for any payment received (the patient, reception, finance,
  admin). Admins and finance can refund part or all of a payment, with a reason; the daily cash and online
  totals are on the Billing page.

## Not done yet
- Uploaded files aren't virus-scanned or encrypted at rest beyond what the server's disk provides.
- Access rules are role + care relationship only; there is no "break the glass" emergency access.
- Staff sign in with email and password only (no second step).
- Results are not recorded against lab or imaging orders (an order can be marked done); a result is
  uploaded as a document.
- No insurance claims, waiting list or room/equipment booking.
