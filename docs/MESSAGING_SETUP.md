# Patient messaging — WhatsApp through Chatwoot

All patient messages (login codes, booking confirmations, payment links and
reminders, appointment reminders, bot replies, handovers) leave through one
module, `app/src/lib/messaging.ts`, and are recorded in **Ops → Messages**.

| `MESSAGING_TRANSPORT` | What happens |
|---|---|
| `mock` (default) | Nothing is sent. Every message appears in Ops → Messages. |
| `chatwoot` | Posted on the patient's conversation in the Chatwoot WhatsApp inbox; the inbox's channel delivers it. |
| `meta` | WhatsApp Cloud API directly (templates only, no Chatwoot). Kept for completeness. |

## Prototype: Chatwoot + Evolution API

1. In Evolution API, connect the WhatsApp number and enable its **Chatwoot
   integration**. Evolution creates an **API-type inbox** in Chatwoot and
   forwards every *non-private outgoing* message on it to WhatsApp.
   - Turn **"Sign messages" off** for that integration, otherwise Evolution
     prefixes each message with the Chatwoot user's name (`*Name:*`).
2. In Chatwoot, create an access token for an admin/agent user (Profile →
   Access token) and note the account id and the inbox id (the number in the
   inbox's settings URL).
3. Put these in `app/.env.local` (never in chat or git):

   ```
   MESSAGING_TRANSPORT=chatwoot
   OTP_MODE=whatsapp
   CHATWOOT_BASE_URL=https://inbox.mawthook.io
   CHATWOOT_ACCOUNT_ID=…
   CHATWOOT_API_TOKEN=…
   CHATWOOT_WHATSAPP_INBOX_ID=…
   CHATWOOT_MESSAGE_MODE=text
   CHATWOOT_DEFAULT_TEAM_ID=…          # general reception team
   APP_PUBLIC_URL=https://book.…       # where payment links should point
   ```

4. Restart the app, open **Ops → Messages → Send a test** with your own number.
   The message should arrive on WhatsApp and show as *Sent*. If it shows
   *Failed*, the error column has Chatwoot's response.

### How contacts and conversations are matched

- Contacts are found by phone number (E.164, `+965…`). If Evolution already
  created the contact (it stores the WhatsApp JID in `identifier`), that contact
  is reused — the app never overwrites `identifier`, because Evolution sends to
  it first.
- The patient's open (non-resolved) conversation on the inbox is reused; if
  there is none, a new one is created with status **pending** (the bot queue),
  so automatic messages don't fill agents' unassigned list.

### Things to know

- **Agents can read login codes** in the conversation, because in this setup
  the code is a normal WhatsApp message. Acceptable for a prototype; in
  production restrict that inbox's visibility or rely on Meta's authentication
  template.
- Evolution API is an unofficial WhatsApp client. Meta can restrict numbers
  that use it; don't use the clinic's main number for the prototype.

## Handover to staff (department teams)

When a patient asks the WhatsApp assistant for a person, the conversation is:
assigned to the department's Chatwoot team → set to **open** → given a private
note summarising the request. With the team's **Allow auto assign** setting on,
Chatwoot picks an available agent in that team.

- Create one Chatwoot team per department (e.g. *Bariatric*, *GI & Endoscopy*)
  plus a general *Reception* team, and turn on auto-assign for each.
- Map them in **Ops → Departments → Edit → WhatsApp handover team** (a dropdown
  of your Chatwoot teams once connected).
- Set `CHATWOOT_DEFAULT_TEAM_ID` to the Reception team for requests that aren't
  about a specific department.

## Production: WhatsApp Cloud inbox (Meta) through Chatwoot

Switch the inbox and the mode — no code change:

```
CHATWOOT_WHATSAPP_INBOX_ID=<the WhatsApp Cloud inbox>
CHATWOOT_MESSAGE_MODE=template
CHATWOOT_TEMPLATE_LANG=ar               # or en_US, as registered
CHATWOOT_TEMPLATE_OTP=…                 # one name per message below
```

Outside the 24-hour customer-service window WhatsApp only delivers approved
templates. Register these (category **Utility**, except the login code which is
**Authentication**) with the body variables **in this order**:

| Setting | Variables `{{1}}…` |
|---|---|
| `CHATWOOT_TEMPLATE_OTP` | 1 code |
| `CHATWOOT_TEMPLATE_BOOKING_CONFIRMED` | 1 patient name · 2 doctor · 3 date & time · 4 branch · 5 booking reference |
| `CHATWOOT_TEMPLATE_APPOINTMENT_REMINDER` | 1 patient name · 2 doctor · 3 date & time · 4 branch |
| `CHATWOOT_TEMPLATE_PAYMENT_LINK` | 1 patient name · 2 doctor · 3 date & time · 4 branch · 5 amount · 6 pay-by time · 7 payment link |
| `CHATWOOT_TEMPLATE_PAYMENT_REMINDER` | 1 patient name · 2 amount · 3 pay-by time · 4 payment link |
| `CHATWOOT_TEMPLATE_BOOKING_EXPIRED` | 1 patient name · 2 doctor · 3 date & time |
| `CHATWOOT_TEMPLATE_BOOKING_CANCELLED` | 1 patient name · 2 doctor · 3 date & time · 4 refund note |
| `CHATWOOT_TEMPLATE_APPROVAL_REQUESTED` | 1 patient name · 2 doctor · 3 date & time · 4 answer-by time |
| `CHATWOOT_TEMPLATE_BOOKING_APPROVED` | 1 patient name · 2 doctor · 3 date & time · 4 branch · 5 amount · 6 pay-by time · 7 payment link |
| `CHATWOOT_TEMPLATE_BOOKING_DECLINED` | 1 patient name · 2 doctor · 3 date & time · 4 other times (one line, ` | ` separated) |
| `CHATWOOT_TEMPLATE_APPROVAL_LAPSED` | 1 patient name · 2 doctor · 3 date & time · 4 other times |
| `CHATWOOT_TEMPLATE_CLINIC_CANCELLED` | 1 patient name · 2 doctor · 3 date & time · 4 refund note · 5 other times |
| `CHATWOOT_TEMPLATE_STAFF_ALERT` | 1 the alert text (to a doctor or the front desk) |

The plain-text wording in `app/src/lib/messaging/catalog.ts` is a good starting
point for the template bodies (Arabic and English versions are both there).
Bot replies and handover messages are sent as plain text — they always answer a
message the patient just sent, so they're inside the 24-hour window.

Unverified until tested against your Chatwoot: how your Chatwoot version
applies `template_params` on a WhatsApp Cloud inbox. Send a test in template
mode before going live.
