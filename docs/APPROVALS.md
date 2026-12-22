# Booking approvals

A service can be switched to **Needs approval** (Ops → Services → Edit). Bookings for it become requests.

## What the patient sees
1. They pick a time as usual. The last step says *Send your request*; there is no payment yet.
2. They are told by WhatsApp that the request arrived and when to expect an answer. The time stays held for them.
3. **Approved:** they get a message with a payment link and the normal payment window (Booking policies → Payment) starts. Once they pay, the visit is confirmed. A free service, or one that doesn't need payment, is confirmed on approval.
4. **Declined, or no answer in time:** nothing is charged, the time is released, and they are sent the nearest times with the same doctor and the earliest time with up to two other doctors.

## Who answers, and how fast
- The doctor, or reception, whichever acts first. A doctor can only answer their own requests; reception and admins can answer any. A second answer is refused ("already answered").
- Requests are on **Ops → Booking requests** (reception, admins) and **Doctor → Booking requests**, with a banner on each home page.
- The deadline is set under **Booking policies → Approvals**: by the end of the clinic day (default), or within a number of hours. It is never later than the payment-before-visit margin (at least 30 minutes) before the visit, so there is time to pay. A request for a time too close to answer is refused at the last step.
- The scheduled job (`/api/cron/expire-holds`) releases unanswered requests, so it must be running (see PAYMENTS_AND_JOBS.md).

## Alerts to staff
New requests appear in the queue straight away. They are also sent by WhatsApp to the doctor's number (Ops → Specialist → *WhatsApp number for booking alerts*, staff only) and to the branch phone, when those are set. In template mode this needs the `STAFF_ALERT` template (see MESSAGING_SETUP.md).

## When the clinic can't make it
A confirmed visit can be cancelled by its doctor, reception or an admin (doctor schedule → *Can't make it*). The patient is **always refunded in full**, whatever the usual cut-off, told, and sent other times and doctors. They book again and pay again; the money is not carried over.

## Safety
Nothing can be paid or confirmed while a request is unanswered. This is enforced inside payment and confirmation, not just hidden on screen, so the website, the WhatsApp assistant and staff tools all follow it.

## Not covered
- Moving an approved visit to another time (a reschedule) does not ask again.
- Approval is per service. A per-doctor setting is not built.
- Alerts need a number on file; without one, staff see requests only in the queue.
