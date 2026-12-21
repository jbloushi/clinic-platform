# Clinic Platform

A clinic operating system for Kuwait: a bilingual (English / Arabic) **patient site** for booking and
paying, a **clinic operations portal** for reception, finance and admins, and a **doctor portal** for
schedules and consultations, plus a WhatsApp booking assistant.

Everything lives in one Next.js application and one MariaDB database: patients, doctors,
appointments, signed consultations and the chart (problems, allergies, medications, vitals,
documents), bookings, payments, policies and messages. There is no separate medical-record system.

## Run it locally

```bash
cd app
cp ../.env.example .env.local          # and a matching .env; set ADAPTER_DATABASE_URL
npm ci
npm run setup:database                 # migrate and seed demo staff, clinic, doctors, patients
npm run dev
```

For a quick look without a database, set `USE_MOCK_DATA=true` (demo data held in memory, reset on
restart). Demo logins: a patient is any mobile number with OTP `123456`; staff are
`admin|reception|doctor|finance@clinic.local` with password `demo1234`.

Tests: `npx vitest run` (unit) and `npm run test:integration` (needs the local database).

## Where things are

```
app/      the Next.js application (src/, prisma/, scripts/, tests/)
docs/     how to run, deploy, back up and operate it
poc/      early typed contract and mock data sample
```

Start with:

- [docs/DEPLOY_VPS.md](docs/DEPLOY_VPS.md) — installing and updating the server
- [docs/DATABASE_MODE.md](docs/DATABASE_MODE.md) — the clinic record, chart safeguards, documents
- [docs/BACKUP_AND_RESTORE.md](docs/BACKUP_AND_RESTORE.md) — backups (required before real patient data)
- [docs/MESSAGING_SETUP.md](docs/MESSAGING_SETUP.md), [docs/WHATSAPP_ASSISTANT.md](docs/WHATSAPP_ASSISTANT.md),
  [docs/PAYMENTS_AND_JOBS.md](docs/PAYMENTS_AND_JOBS.md), [docs/CALENDAR_SYNC.md](docs/CALENDAR_SYNC.md),
  [docs/CIVIL_ID.md](docs/CIVIL_ID.md)
- [app/DESIGN.md](app/DESIGN.md) — design rules (colour, type, 44px touch targets)

`.env.example` at the root lists every setting. [docs/archive/](docs/archive) holds earlier planning
documents, kept for history.
