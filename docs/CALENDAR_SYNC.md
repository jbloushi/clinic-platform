# Doctor calendar sync (Google and Apple/iCloud)

A doctor connects their own calendar once (**Doctor portal → Calendar sync**;
admins can manage a doctor's from **Ops → Specialists → the doctor → Calendar sync**).
After that, two things happen automatically:

| Direction | What happens |
|---|---|
| **Clinic → calendar** | Each *confirmed* appointment is added to the doctor's calendar (time, service, branch, booking reference). Cancelled, moved or released bookings are removed. |
| **Calendar → clinic** | The doctor's *busy times* block those slots for patients — in the website, the WhatsApp assistant and anywhere else slots are listed — and are checked again at the moment a booking is made. |

Each direction can be switched off per connection, and a connection can be
removed at any time (the clinic's entries are removed from the calendar and the
blocked times are released).

## Privacy

- **Written:** appointment time, service name, branch, booking reference, and the
  words "Patient details are in the clinic system." **Never** a patient's name,
  phone number or any clinical information (calendars sync to phones and
  third-party services).
- **Read:** only start/end times. Titles, guests, locations and notes of the
  doctor's own events are never stored. Events the doctor marks *Free*, declined
  invitations, cancelled events, birthdays and the clinic's own entries don't
  block anything. All-day events block the whole clinic day.
- **Credentials:** a Google refresh token or an Apple app-specific password,
  stored encrypted (AES-256-GCM, `CALENDAR_TOKEN_ENCRYPTION_KEY`). They are never
  shown in the interface or returned by any API.

## Setup

### Encryption key (required)
`CALENDAR_TOKEN_ENCRYPTION_KEY` — already generated in `app/.env.local`. On the
server generate a new one and keep it safe; **changing it disconnects saved
calendars** (doctors reconnect).

### Apple (iCloud) — works with no setup
The doctor needs an **app-specific password** (Apple has no sign-in option for
calendars): appleid.apple.com → Sign-In and Security → App-Specific Passwords →
"+", then paste the Apple ID and that password on the Calendar sync page, pick
the calendar, and connect. Other CalDAV services (Fastmail, Nextcloud…) work
through "Another calendar service". Server addresses must be public `https`
addresses.

### Google — needs a Google Cloud OAuth client (once)
1. console.cloud.google.com → create/select a project → **APIs & Services →
   Library → Google Calendar API → Enable**.
2. **OAuth consent screen**: *External*; add scopes `openid`, `email` and
   `…/auth/calendar.events`. While the app is in *Testing*, add each doctor's
   Google account as a **test user**; to let any doctor connect, publish the app
   (the `calendar.events` scope is "sensitive", so Google asks for a short
   verification for production use).
3. **Credentials → Create credentials → OAuth client ID → Web application**.
   Authorised redirect URI: `<APP_PUBLIC_URL>/api/calendar/google/callback`
   (locally `http://localhost:3000/api/calendar/google/callback`).
4. Put the client ID and secret in `app/.env.local`
   (`GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`) and restart.
   Until then the Google button explains it isn't set up and Apple works.

### Scheduled job
`POST /api/cron/calendar-sync` every 10 minutes
([PAYMENTS_AND_JOBS.md](PAYMENTS_AND_JOBS.md)). Without it, busy times are still
refreshed at connection time and re-checked live when a booking is made, but
failed calendar writes won't be retried and busy times go stale.

## How it behaves when things go wrong

- A calendar that is down or slow **never** blocks or fails a booking. The failure
  is recorded on the connection (visible to the doctor) and repaired by the job.
- If Google access is revoked or an Apple password is rejected the connection
  shows **Needs attention** and the doctor reconnects.
- The live check at booking time fails open (4 s limit): a slow calendar can't
  stop a patient booking, at worst a very recent personal meeting is missed.
- If a doctor deletes a clinic entry from their own calendar it stays deleted
  until that booking changes.

## Not covered

- Only the doctor's primary Google calendar is used (Apple: the one chosen).
- Reading uses a 75-day window.
- Verified here against a real CalDAV server (Radicale) and a stand-in for
  Google's API; **not yet against real iCloud or Google accounts** — please test
  with a doctor's own accounts before relying on it.
