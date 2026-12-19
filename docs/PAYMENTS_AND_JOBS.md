# Payments and scheduled jobs

## How online payment works

1. A patient chooses **Pay** on the website, or reception sends a payment link
   (`POST /api/booking-holds/<id>/payment-link`, and later the WhatsApp assistant).
2. The booking moves to **awaiting payment**. Its hold now lasts until the
   *payment deadline* from the booking policy (default: 2 hours, but never later
   than 1 hour before the visit), so the slot is really kept for that long.
3. The patient opens `/pay/<booking id>` — from the website, or from the link on
   WhatsApp (it works on a phone that isn't logged in to the website).
4. When the gateway reports success the booking is confirmed and the
   confirmation message goes out. A failed payment can be retried until the
   deadline.
5. Unpaid bookings get reminders (default 30 and 90 minutes after booking) and
   are released at the deadline; the patient is told.
6. Cancelling a confirmed, paid booking refunds the share set in the policy
   (default: 100% in time, 0% late). Money that arrives *after* a booking was
   released is refunded automatically.

### Prototype vs production

`PAYMENTS_PROVIDER=mock` shows a simulated KNET checkout (clearly marked as a
test, no card needed, nothing charged) where a tester chooses *paid* or
*failed*. The real KNET integration replaces it behind the same
`PaymentProvider` interface (`app/src/lib/payments/`): create a session that
returns the bank's redirect URL, then call `completePayment()` from the return /
notify handler. Nothing else in the app changes. Needs the bank's Tranportal
credentials (`KNET_*` in `.env.local`) and integration documents.

## Scheduled jobs

These jobs are `POST` requests with `Authorization: Bearer $CRON_SECRET`.

| Job | Run every | Does |
|---|---|---|
| `/api/cron/expire-holds` | 5 minutes | Releases unpaid bookings past their deadline and abandoned reservations, tells patients, sends payment reminders |
| `/api/cron/send-reminders` | 15 minutes | Sends appointment reminders at each booking policy's lead time (default 24 h) |
| `/api/cron/calendar-sync` | 10 minutes | Refreshes doctors' busy times from Google/iCloud and re-sends calendar entries that failed (see [CALENDAR_SYNC.md](CALENDAR_SYNC.md)) |

All are safe to run twice: every message is recorded on the booking's timeline
first, so nothing is sent twice.

```powershell
$secret = (Get-Content app/.env.local | Where-Object { $_ -like 'CRON_SECRET=*' }).Split('=')[1]
Invoke-RestMethod -Method Post -Uri http://localhost:3000/api/cron/expire-holds -Headers @{ Authorization = "Bearer $secret" }
```

On the VPS use cron (or aaPanel's scheduled tasks) with `curl -X POST -H "Authorization: Bearer …"`.
