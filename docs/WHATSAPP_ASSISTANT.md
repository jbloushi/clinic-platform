# WhatsApp booking assistant

Patients message the clinic's WhatsApp in **Kuwaiti Arabic, Modern Arabic or
English** (Arabic typed in Latin letters works too). The assistant books,
reschedules and cancels appointments, answers where/how-much questions, and
sends payment links — using the same availability, booking policies, payment
and refund rules as the website. Anything else goes to a person in Chatwoot.

Try it without WhatsApp: **Ops → WhatsApp assistant → Try the assistant**.

## Personal number or demo: switch it on with a phrase

By default the assistant answers every conversation on the clinic's WhatsApp number. If that number is
also your personal one, set **`ASSISTANT_ACTIVATION_PHRASE`** (for example `/clinic`) in `app/.env.local`
and restart. Then:

- The assistant stays **silent** in every conversation, including your friends' and family's.
- Someone sends `/clinic` (or `/clinic book me a dermatology appointment`) and the assistant starts answering
  in that conversation, even if a Chatwoot agent is assigned to it.
- `/stop` switches it off again and clears the conversation. It also switches itself off after
  `ASSISTANT_ACTIVE_MINUTES` (default 60) without a message.
- The phrase must be a whole word: `/clinics` or text before it does nothing. Only incoming messages count,
  so a phrase you type yourself on the phone in someone else's chat has no effect.

## How it decides things

```
patient message ─▶ parser (built-in Arabic/English rules)
                     └─ if unclear, PulseAI reads it as a second opinion
                  ─▶ conversation logic (this server)  ─▶ fixed reply text
                       • real slots only (same engine as the website)
                       • booking policy checked (window, deadline, cancel cutoff…)
                       • nothing is booked until the patient says yes
```

- **The model never writes replies and never books.** It only extracts what the
  patient meant (department, doctor, day, time…). Its answer is checked against
  the real catalogue and calendar; an invented doctor, a past date or a bad time
  is thrown away. With no model configured, the built-in rules still handle
  normal requests.
- **Replies are fixed text** in `app/src/lib/assistant/replies.ts` (Arabic in
  Kuwaiti dialect, English). A Kuwaiti reviewer can read and adjust every line
  there. Dialect understanding lives in `parser.ts` and is covered by tests
  (`parser.test.ts`): *باجر، عقب باجر، أبي، شنو، الصبح، العصر، بعد المغرب،
  Arabic-Indic digits, "abi maw3ed bukra"*.
- **No login code for WhatsApp bookings.** The number the patient writes from
  is already verified by WhatsApp, so the assistant books for it directly (and
  asks for the patient's name the first time).

## What it can do

| Patient says | Happens |
|---|---|
| "أبي موعد باجر الصبح" / "I need an appointment tomorrow morning" | Asks only what's missing (branch, department/doctor, day), offers up to 5 real times, confirms, books, sends the payment link |
| "أبي موعد عند دكتور عمر الأحد" | Same, with that doctor |
| "شنو مواعيدي" / "my appointments" | Lists upcoming bookings |
| "أبي رابط الدفع" / "send the payment link" | Re-sends the link for a booking awaiting payment |
| "ألغي موعدي" / "cancel my appointment" | Shows the refund per policy, asks to confirm, cancels, refunds, sends the cancellation message |
| "أبي أغير موعدي" / "reschedule" | Picks the booking, offers new times for the same doctor, confirms, moves it (payment carries over) |
| "وين موقعكم؟" / "كم السعر؟" | Branches / price list |
| "أبي أكلم موظف", a medical question, "إسعاف" | Hands over to a person (emergency also tells the patient to call 112); the assistant then stays quiet |
| "هلا" / "hi" / "القائمة" / "menu" / "0" | Numbered main menu: book, my appointments, change, cancel, payment link, prices & locations, talk to our team |
| Mid-booking: "لا", "دكتور ثاني", "يوم ثاني", "فرع ثاني", "قسم ثاني", "أي دكتور" / "no", "another doctor", "another day" | Changes only that part and keeps the rest (branch, department, day). "No" opens a numbered "what would you like to change?" menu; "another doctor" lists the other doctors for that department and branch, or says there is only one |
| "abi maw3ed bukra", "shlonik" (Arabic in Latin letters) | Understood, and answered in Arabic |
| Something it can't understand twice in a row | Shows the menu the first time, hands over the second |

Policy refusals are explained in the patient's language, e.g. cancelling inside
the cancellation cutoff, or moving a booking more times than allowed.

## Connecting it to Chatwoot

1. **Secret.** `CHATWOOT_BOT_WEBHOOK_SECRET` is already generated in
   `app/.env.local`. Set `APP_PUBLIC_URL` to the address Chatwoot can reach
   (locally: a tunnel such as `cloudflared tunnel --url http://localhost:3000`).
2. **Webhook.** Chatwoot → Settings → Integrations → **Webhooks** → Add:
   - URL: `<APP_PUBLIC_URL>/api/chatwoot/webhook?token=<CHATWOOT_BOT_WEBHOOK_SECRET>`
   - Event: **Message created** only.
   (An Agent Bot with the same URL as its *outgoing URL* works too. Signed
   webhooks are accepted: the `X-Chatwoot-Signature` header is verified.)
3. **Messaging.** `MESSAGING_TRANSPORT=chatwoot` and the `CHATWOOT_*` values from
   [MESSAGING_SETUP.md](MESSAGING_SETUP.md), so replies go out through the same
   inbox. In Evolution's Chatwoot settings turn **"Conversation pending" on**
   (new chats start with the assistant) and **"Sign messages" off**.
4. **Teams.** Create one Chatwoot team per department (auto-assign on) and map
   them in Ops → Departments; set `CHATWOOT_DEFAULT_TEAM_ID` for general reception.

### Who has the conversation

- The assistant answers while a chat is **unassigned**. It ignores chats that
  have an **agent assigned**, and goes quiet after it hands over.
- To give a chat **back to the assistant**, set its status to **Pending** in
  Chatwoot. (A patient can also type "مساعد" / "assistant".)
- Voice notes and attachments get a polite "please type your request" reply.
- Webhook retries are ignored (each Chatwoot message id is processed once).

## Language model (PulseAI)

Optional but recommended for unusual phrasing. In `app/.env.local`:

```
LLM_BASE_URL=https://pulseai.cloudpulse.online/openai/v1
LLM_API_KEY=<key from the PulseAI chat app → Settings → API Keys>
LLM_MODEL=<a model from GET /openai/v1/models>
```

It is asked only when the built-in rules can't make sense of a message, with
thinking switched off for speed, a 25-second limit, and falls back to the
rules if the gateway is slow, out of quota or down. Patient names, phone
numbers and booking details are **not** sent — only the message text and the
list of branches, departments and doctor names.

Choosing a model: try a few from `/models` on the simulator with Kuwaiti
phrases; larger models (14B+) read dialect and Latin-letter Arabic better than 4B.

## Limits to know about

- Bookings are for one visit at a time; a patient booking for a relative should
  use the number of the person being booked or ask for a person.
- Hours differ by doctor, so the assistant shows real times rather than quoting hours.
- Replies for lists use numbers (1️⃣…); patients answer with the digit or the word, or just write what they
  want (free text works on every menu). `0` always brings back the main menu.
- Menus are numbered text, which works on every WhatsApp channel (Evolution today). Real WhatsApp buttons and
  lists need the Meta Cloud API channel; the menus are built as data (`lib/assistant/menu.ts`), so they can be
  sent as interactive messages later without changing the conversation logic.
- Common replies have a few equivalent phrasings, picked at random, so the chat doesn't feel robotic. Times,
  prices and policy wording never vary.
- Everything it does is on the booking's timeline and in **Ops → Messages**;
  conversations appear in **Ops → WhatsApp assistant**.
