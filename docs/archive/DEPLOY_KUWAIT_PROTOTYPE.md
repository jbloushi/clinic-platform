> **Archived.** Written while the platform was still planned around OpenEMR, which has since been
> removed. Kept for history; some of it no longer matches the product. For how things work now, see
> [README.md](../../README.md) and [DEPLOY_VPS.md](../DEPLOY_VPS.md).

# Deploying the Kuwait prototype to the aaPanel VPS

Updates the **existing** `book.mawthook.io` install (see [DEPLOY_VPS.md](DEPLOY_VPS.md) for the
first-ever setup) to the branch that adds booking policies, the WhatsApp assistant, simulated KNET
payment, calendar sync, the Arabic site and Civil ID. Run these steps **on the VPS**; the assistant
that wrote them has no access to it.

What changes for a running install:

| | |
|---|---|
| New tables / columns | ~15 tables and a few columns, all additive, applied with `prisma db push` (the existing database was built with `db push`, so do **not** use `migrate deploy`). |
| Data rows | `npm run post-deploy` adds the default booking policy `db push` can't. |
| Behaviour | Bookings now require **online payment** (simulated KNET page) unless a policy allows paying at the clinic; the old `/api/bookings` endpoint is gone. Patient mobiles are stored as `+965…`. |
| Background jobs | Three cron calls (§5) — without them unpaid bookings are never released and no reminders go out. |

> Tested locally in **mock mode** only. The OpenEMR-backed paths are unchanged code, but this
> exact combination has not been run against your OpenEMR yet — see the smoke test in §7.

---

## 1. Before you touch anything — back up

```bash
mysqldump -u root -p --single-transaction clinic_platform > ~/clinic_platform-$(date +%F).sql
# once the new code is deployed, use `npm run backup` instead — see BACKUP_AND_RESTORE.md
git -C /www/wwwroot/clinic-app rev-parse HEAD        # note this commit — it is your rollback point
```

## 2. Environment (`app/.env.local`; mirror the DB lines in `app/.env`)

Keep everything already there and **add**:

```bash
APP_PUBLIC_URL=https://book.mawthook.io

# Background jobs + calendar token/Civil ID encryption + assistant webhook
CRON_SECRET=<openssl rand -hex 24>
CALENDAR_TOKEN_ENCRYPTION_KEY=<openssl rand -hex 32>        # 64 hex chars; losing it makes saved calendar connections and Civil IDs unreadable — back it up
CHATWOOT_BOT_WEBHOOK_SECRET=<openssl rand -hex 24>

# Messaging (fill after §3; leave MESSAGING_TRANSPORT=mock until Chatwoot works)
MESSAGING_TRANSPORT=mock
CHATWOOT_BASE_URL=
CHATWOOT_ACCOUNT_ID=
CHATWOOT_API_TOKEN=
CHATWOOT_WHATSAPP_INBOX_ID=
CHATWOOT_MESSAGE_MODE=text
CHATWOOT_DEFAULT_TEAM_ID=

# Assistant language model (optional)
ASSISTANT_ENABLED=true
LLM_BASE_URL=https://pulseai.cloudpulse.online/openai/v1
LLM_API_KEY=
LLM_MODEL=

# Google calendar (optional)
GOOGLE_OAUTH_CLIENT_ID=
GOOGLE_OAUTH_CLIENT_SECRET=

PAYMENTS_PROVIDER=mock
```

`OTP_MODE` stays `mock` (code `123456`) until step 4 of §3 — don't switch it before messages are
really arriving, or nobody can sign in.

## 3. Deploy

```bash
cd /www/wwwroot/clinic-app/app
./scripts/deploy-vps.sh claude/local-deployment-testing-d79b81    # or `main` once PR #2 is merged
```

The script: fetches the branch, `npm ci`, `prisma generate`, `prisma db push` (never with
`--accept-data-loss` — if it would drop data it stops), `npm run post-deploy`, `npm run build`,
`pm2 restart`, then checks the site answers HTTP 200. It refuses to run if the server has local edits.

Then, once:

```bash
npm run normalize:mobiles -- --dry-run     # existing patients stored as "50001234" → "+96550001234"
npm run normalize:mobiles                  # review the dry run first; conflicting numbers are listed, not merged
```

If `db push` reports it would lose data, **stop** and send me the message — don't force it.

### Optional: run without OpenEMR
To use the platform's own database for patient and clinical records instead of OpenEMR, see
[DATABASE_MODE.md](DATABASE_MODE.md) (set `DATA_PROVIDER=database`). The step-by-step switch, go-live
checklist and rollback are in [CUTOVER_FROM_OPENEMR.md](CUTOVER_FROM_OPENEMR.md); set up
[backups](BACKUP_AND_RESTORE.md) before any real patient data.

## 4. Connect Chatwoot and the assistant

1. In Evolution API, the WhatsApp instance is already connected to Chatwoot as an inbox → put the
   inbox's numeric id in `CHATWOOT_WHATSAPP_INBOX_ID`, plus `CHATWOOT_BASE_URL`, `CHATWOOT_ACCOUNT_ID`
   and an agent's API token (`CHATWOOT_API_TOKEN`). In Evolution's Chatwoot settings: **Conversation
   pending = on**, **Sign messages = off**.
2. Chatwoot → Settings → Integrations → **Webhooks** → add
   `https://book.mawthook.io/api/chatwoot/webhook?token=<CHATWOOT_BOT_WEBHOOK_SECRET>`, event
   **Message created** only.
3. One Chatwoot team per department (auto-assign on); map them in Ops → **Departments**; set
   `CHATWOOT_DEFAULT_TEAM_ID` for general reception.
4. Set `MESSAGING_TRANSPORT=chatwoot`, `pm2 restart clinic-web --update-env`, then send a test from
   Ops → **Messages**. When it arrives on your phone, set `OTP_MODE=whatsapp` and restart again.
5. LLM: set `LLM_API_KEY` and `LLM_MODEL` (try models from `GET /openai/v1/models` on Ops → **WhatsApp
   assistant**, the simulator). The assistant works without it, using its rules parser.

Details: [MESSAGING_SETUP.md](MESSAGING_SETUP.md), [WHATSAPP_ASSISTANT.md](WHATSAPP_ASSISTANT.md).

## 5. Background jobs (`crontab -e`, or aaPanel → Cron)

```cron
*/5  * * * * curl -s -X POST https://book.mawthook.io/api/cron/expire-holds   -H "Authorization: Bearer <CRON_SECRET>" >/dev/null
*/15 * * * * curl -s -X POST https://book.mawthook.io/api/cron/send-reminders -H "Authorization: Bearer <CRON_SECRET>" >/dev/null
*/10 * * * * curl -s -X POST https://book.mawthook.io/api/cron/calendar-sync  -H "Authorization: Bearer <CRON_SECRET>" >/dev/null
```

Check one by hand first — it should answer `{"ok":true,…}`, not 401/503.

## 6. Google calendar

1. Google Cloud Console → a project → **APIs & Services → Library** → enable **Google Calendar API**.
2. **OAuth consent screen**: External; add the demo doctor's Google address under **Test users**
   (an unverified app can only be used by test users — fine for the demo).
3. **Credentials → Create OAuth client ID → Web application**. Authorised redirect URI exactly:
   `https://book.mawthook.io/api/calendar/google/callback`
4. Put the id/secret in `.env.local`, restart. Scopes requested: `openid`, `email`, `calendar.events`.
5. Log in as the doctor → **Calendar** → **Connect Google**. iCloud needs no setup here: the doctor
   enters their Apple ID and an app-specific password (appleid.apple.com → Sign-In and Security).

Details: [CALENDAR_SYNC.md](CALENDAR_SYNC.md).

## 7. Smoke test (in this order)

1. `https://book.mawthook.io/` loads; the **EN/ع** switch flips to Arabic right-to-left.
2. Ops → **Booking policies** shows the clinic default (payment required, pay within 2 h, cancel until 24 h before).
3. Ops → **Offerings**: at least one doctor/service/branch exists (otherwise `/book/v2` is empty).
4. Book as a visitor → details → code → review → **Pay** → simulated checkout → *Simulate successful payment* → confirmation, and the appointment appears in Ops → **Calendar**.
5. Same booking, but let the payment deadline pass (or lower it in the policy): the slot is released by the cron and the patient is told.
6. Ops → **WhatsApp assistant** simulator: send `أبي موعد بكرة` and `book me a dermatology appointment`.
7. From a real phone: message the clinic's WhatsApp number — the bot answers; type "agent" to hand over.
8. Doctor → **Calendar** → connect Google; busy events block that doctor's slots; a new booking appears in their calendar within a few minutes.
9. Profile → add a Civil ID (use a real one, or compute a valid test number); Ops → patient shows `••••••••1234`.

## Rollback

```bash
cd /www/wwwroot/clinic-app/app
git checkout <commit noted in §1> && npm ci && npm run build && pm2 restart clinic-web
```

The extra tables stay in the database, unused and harmless. Restore the §1 dump only if data was
lost. Patient mobiles rewritten to `+965…` remain; the previous code expects the old format, so
re-import the dump if you roll back past that.
