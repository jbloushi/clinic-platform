import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { env } from '@/lib/env';
import { getDataProvider } from '@/lib/data';
import { notifyBookingExpired, notifyPaymentReminder } from '@/lib/notify';
import { lapseUnanswered } from '@/lib/booking/approval';
import { isMessagingEnabled } from '@/lib/messaging';
import { duePaymentReminder, policyForHold } from '@/lib/booking/policy';

export const dynamic = 'force-dynamic';

/** Statuses that still occupy a slot without the visit being settled. */
const PROVISIONAL = ['held', 'pending_payment'];

/**
 * Release booking holds whose window has passed.
 *
 * Without this, an abandoned checkout keeps its slot forever: the hold's
 * `activeSlotKey` stays in the unique index and no one else can take the time.
 * Expiring the row clears the key and frees it.
 *
 * Only provisional holds are touched. A confirmed booking is a real
 * appointment and is never expired here, regardless of age — those end via
 * cancellation or by being marked completed/no-show at the clinic.
 *
 * Auth is a shared secret so a scheduler can call it without a session. When
 * CRON_SECRET is unset the route refuses rather than running open.
 */
export async function POST(req: NextRequest) {
  if (!env.CRON_SECRET) {
    return NextResponse.json({ error: 'cron_not_configured' }, { status: 503 });
  }
  const provided = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (provided !== env.CRON_SECRET) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  const now = new Date();
  const stale = await prisma.bookingHold.findMany({
    where: {
      status: { in: PROVISIONAL },
      holdExpiresAt: { lt: now },
      activeSlotKey: { not: null },
    },
    select: { id: true, status: true, patientIdentityId: true, appointmentId: true },
    take: 500,
  });

  const dp = getDataProvider();
  let expired = 0;
  const reminded = await sendPaymentReminders(now);
  const lapsed = await lapseUnanswered(now);
  // Safety net: a cancelled or expired booking must never keep its time blocked.
  await prisma.practitionerSlotLock.deleteMany({ where: { hold: { status: { in: ['cancelled', 'expired'] } } } });

  for (const hold of stale) {
    try {
      // Slot-lock rows don't cascade-delete on a status update (only on hold
      // deletion) — without this an expired hold keeps blocking its buckets.
      await prisma.$transaction([
        prisma.practitionerSlotLock.deleteMany({ where: { holdId: hold.id } }),
        prisma.bookingHold.update({
          where: { id: hold.id },
          data: { status: 'expired', activeSlotKey: null },
        }),
      ]);
      expired += 1;

      if (hold.status === 'pending_payment') {
        // The patient was asked to pay and didn't: close the open payment, record why, tell them.
        await prisma.payment.updateMany({ where: { bookingHoldId: hold.id, status: 'pending' }, data: { status: 'failed' } });
        await prisma.bookingChange.create({ data: { bookingId: hold.id, type: 'EXPIRED', changedById: 'system:cron', newData: { reason: 'payment_deadline_passed' } } });
        if (hold.patientIdentityId) void notifyBookingExpired(hold.id);
      }

      // A hold that got as far as writing the appointment leaves an appointment
      // behind; cancel it so the EMR calendar matches what we just released.
      if (hold.appointmentId) {
        await dp.updateAppointmentStatus(hold.appointmentId, 'cancelled').catch(() => {});
      }
      await prisma.auditLog
        .create({
          data: {
            actor: 'system',
            action: 'booking.expired',
            target: hold.id,
            metadata: JSON.stringify({ appointmentId: hold.appointmentId }),
          },
        })
        .catch(() => undefined);
    } catch {
      // One bad row shouldn't strand the rest of the batch; the next run retries it.
    }
  }

  return NextResponse.json({ ok: true, expired, paymentReminders: reminded, approvalRequestsLapsed: lapsed });
}

/**
 * Remind patients with an unpaid booking, per policy (default: 30 and 90
 * minutes after booking). Only the latest due reminder goes out, each once —
 * a PAYMENT_REMINDER_SENT entry (with the offset) is the dedupe key.
 */
async function sendPaymentReminders(now: Date): Promise<number> {
  if (!isMessagingEnabled()) return 0;
  const waiting = await prisma.bookingHold.findMany({
    where: { status: 'pending_payment', holdExpiresAt: { gt: now }, patientIdentityId: { not: null } },
    include: { changes: { where: { type: { in: ['PAYMENT_STARTED', 'PAYMENT_REMINDER_SENT'] } }, orderBy: { changedAt: 'asc' } } },
    take: 200,
  });

  let sent = 0;
  for (const hold of waiting) {
    // Cash bookings are already confirmed; only online-payment waits get reminders.
    const started = hold.changes.find((c) => c.type === 'PAYMENT_STARTED' && (c.newData as { method?: string } | null)?.method === 'card');
    if (!started) continue;
    const policy = await policyForHold(hold);
    if (policy.paymentReminderMinutes.length === 0) continue;
    const alreadySent = hold.changes
      .filter((c) => c.type === 'PAYMENT_REMINDER_SENT')
      .map((c) => Number((c.newData as { offsetMinutes?: number } | null)?.offsetMinutes))
      .filter(Number.isFinite);
    const offset = duePaymentReminder(policy, started.changedAt, hold.holdExpiresAt, alreadySent, now);
    if (offset === null) continue;
    // Claim first so a parallel run can't send the same reminder.
    await prisma.bookingChange.create({
      data: { bookingId: hold.id, type: 'PAYMENT_REMINDER_SENT', changedById: 'system:cron', newData: { offsetMinutes: offset } },
    });
    void notifyPaymentReminder(hold.id, hold.holdExpiresAt);
    sent += 1;
  }
  return sent;
}

