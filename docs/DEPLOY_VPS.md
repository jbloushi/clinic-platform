# Deployment runbook — the aaPanel VPS

How the platform is installed and updated on the VPS. It is one Next.js app and one MariaDB
database; everything (patients, doctors, appointments, charts, bookings, payments) lives in that
database. Nothing else has to run beside it.

This runbook is **executed by a person on the VPS**. Work top to bottom; each section is a checklist.

> `OTP_MODE=mock` means anyone can verify any mobile number with `123456`. Use it for a demo only,
> and never reuse the demo `AUTH_SESSION_SECRET`.

---

## 0. What the server needs

- aaPanel with **Nginx**, **Node.js ≥ 20** and **PM2**.
- **MariaDB 10.6 or newer.** The current install runs it in Docker (container `clinic-mariadb`, port
  `127.0.0.1:3307`). A MariaDB managed by aaPanel on 3306 works the same way.
- DNS for the site's domain pointing at the VPS, and Git access to this repository.

## 1. Database

Create a dedicated schema and user (use your own password):

```sql
CREATE DATABASE clinic_platform CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'clinic'@'127.0.0.1' IDENTIFIED BY '<strong-pass>';
GRANT ALL PRIVILEGES ON clinic_platform.* TO 'clinic'@'127.0.0.1';
FLUSH PRIVILEGES;
```

If MariaDB runs in Docker, put its data on a **named volume or a host folder** and set a restart
policy (`--restart unless-stopped`), so a reboot or a recreated container keeps the data. Check with:

```bash
docker inspect clinic-mariadb --format '{{.HostConfig.RestartPolicy.Name}} {{range .Mounts}}{{.Source}} {{end}}'
```

## 2. Code and environment

```bash
git clone <repo> ~/projects/clinic_platform && cd ~/projects/clinic_platform/app
npm ci
```

Create **`app/.env.local`** (runtime) and a matching **`app/.env`** (Prisma CLI and seed scripts) from
`.env.example`. Both are gitignored. Minimum:

```
NEXT_PUBLIC_APP_ENV=production
APP_ENV=production
USE_MOCK_DATA=false
DATA_PROVIDER=database
ALLOW_WRITES=true
OTP_MODE=mock
AUTH_SESSION_SECRET=<32+ fresh random chars>        # openssl rand -hex 24
ADAPTER_DATABASE_URL=mysql://clinic:<pass>@127.0.0.1:3307/clinic_platform
DOCUMENT_STORAGE_DIR=/var/clinic-documents          # absolute, outside the web root, backed up
APP_PUBLIC_URL=https://<your-domain>
```

`app/.env` needs at least `ADAPTER_DATABASE_URL`.

The documents folder must exist, belong to the app's user and be private:

```bash
sudo mkdir -p /var/clinic-documents && sudo chown <app-user>: /var/clinic-documents && sudo chmod 700 /var/clinic-documents
```

## 3. First-time setup of a new database

```bash
cd ~/projects/clinic_platform/app
npm run setup:database      # migrate, staff and services, then the demo clinic and offerings
npm run build
```

`seed:clinic` creates demo doctors and patients. **Demo data only.** For a real clinic, add doctors
and patients through Ops and skip it.

If the database was built earlier with `prisma db push` (the current VPS was), `migrate deploy` cannot
run on it. Use the update script in §6 instead, which uses `db push`.

## 4. Run under PM2

```bash
cd ~/projects/clinic_platform/app
pm2 start "npm run start -- -p 3010 -H 127.0.0.1" --name clinic-platform
pm2 save
```

Keep the app bound to `127.0.0.1`. Nginx terminates TLS and proxies to it. **Run exactly one copy**
of the app: two PM2 apps sharing a folder fight over the same build, and a duplicate that cannot
bind its port crash-loops.

## 5. Nginx and TLS

Create an aaPanel site for the domain, issue a Let's Encrypt certificate and proxy it to the app:

```nginx
location / {
    proxy_pass         http://127.0.0.1:3010;
    proxy_http_version 1.1;
    proxy_set_header   Host $host;
    proxy_set_header   X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header   X-Forwarded-Proto $scheme;
    proxy_set_header   Upgrade $http_upgrade;
    proxy_set_header   Connection "upgrade";
}
```

## 6. Updating an existing install

Back up first (see [BACKUP_AND_RESTORE.md](BACKUP_AND_RESTORE.md)):

```bash
cd ~/projects/clinic_platform/app && npm run backup
git -C ~/projects/clinic_platform rev-parse HEAD        # note this — it is your rollback point
```

Then deploy a branch (default `main`). The script's defaults are the live install (PM2 app
`clinic-platform`, `127.0.0.1:3010`); set `PM2_NAME` and `HEALTH_URL` if yours differ:

```bash
cd ~/projects/clinic_platform/app
./scripts/deploy-vps.sh <branch>
```

The script fetches and fast-forwards the branch, runs `npm ci`, `prisma generate` and
`npm run build` (the old version keeps serving meanwhile), then in a short stretch drops leftover
OpenEMR tables, runs `prisma db push` (additive only — it refuses changes that would lose data) and
`npm run post-deploy`, restarts PM2 and checks the site answers HTTP 200. Deploy at a quiet moment:
for those few seconds the old version runs against the updated database. It stops if the server has local
edits or an env file is missing.

If a restart reports the port is busy, something else holds it. Find it with
`ss -ltnp | grep ':3010'` and stop only that process. Never `pkill` Next servers: other sites on the
same server run on Next too.

Rollback:

```bash
cd ~/projects/clinic_platform/app
git checkout <commit noted above> && npm ci && npm run build && pm2 restart clinic-platform
```

## 7. Smoke test

1. The home page loads and **Find a doctor** lists the specialists.
2. A visitor can book: new mobile → OTP `123456` (demo) → slot → pay (test page) → confirmed.
3. Staff sign in at `/login`, open **Calendar**: the booking is there.
4. A doctor signs a consult, and it appears on the patient chart; orders show under Labs and
   Prescriptions.
5. Ops → Settings shows *Platform database* as the data source.

## 8. Production hardening

Still to do before real patients: real WhatsApp delivery for OTPs (the `CHATWOOT_*` settings and an
approved template, see [MESSAGING_SETUP.md](MESSAGING_SETUP.md)), a real payment provider in place of
the simulated KNET page, a second sign-in step for staff, and a tested restore.
