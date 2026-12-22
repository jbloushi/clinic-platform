import type { BookingHold, Payment } from '@prisma/client';
import { prisma } from '@/lib/db';
import { getPaymentProvider } from '@/lib/payments';
import { resolveChargeAmountMinor } from '@/lib/payments/amount';
import { finalizeBooking, type FinalizeResult } from '@/lib/data/finalization';
import { notifyPaymentLink } from '@/lib/notify';
import { paymentDeadline, policyForHold, refundAmountMinor } from '@/lib/booking/policy';

/**
 * Online-payment lifecycle, independent of which gateway is behind it:
 *
 *   held ──beginCardPayment──▶ pending_payment ──completePayment(succeeded)──▶ confirmed
 *                                   │                      └─(failed)── stays pending_payment, may retry
 *                                   └─ deadline passes ──▶ expired (cron), patient told
 *
 * Starting payment stretches the hold's expiry to the policy's payment
 * deadline, so a patient who is told "pay within 2 hours" really has that long.
 */

const ACTIVE = ['held', 'pending_payment', 'finalization_failed'];

export type BeginResult =
  | { ok: true; payment: Payment; redirectUrl?: string; deadline: Date }
  | { ok: false; reason: 'hold_not_found' | 'hold_not_active' | 'hold_expired' | 'no_patient' | 'approval_required' };

/** Create (or reuse) the pending card payment for a hold and set its payment deadline. */
export async function beginCardPayment(holdId: string): Promise<BeginResult> {
  const hold = await prisma.bookingHold.findUnique({ where: { id: holdId } });
  if (!hold) return { ok: false, reason: 'hold_not_found' };
  if (!hold.patientIdentityId) return { ok: false, reason: 'no_patient' };
  if (!ACTIVE.includes(hold.status)) return { ok: false, reason: 'hold_not_active' };
  // Nothing is charged until the request has been approved.
  if (hold.approvalState === 'required' || hold.approvalState === 'requested') return { ok: false, reason: 'approval_required' };
  if (hold.holdExpiresAt < new Date() && hold.status !== 'finalization_failed') return { ok: false, reason: 'hold_expired' };

  const policy = await policyForHold(hold);
  const now = new Date();
  const deadline = paymentDeadline(policy, now, hold.startAt) ?? hold.holdExpiresAt;

  const payments = await prisma.payment.findMany({ where: { bookingHoldId: hold.id }, orderBy: { createdAt: 'desc' } });
  const settled = payments.find((p) => p.status === 'succeeded');
  if (settled) return { ok: true, payment: settled, deadline };
  let payment = payments.find((p) => p.status === 'pending' && p.method === 'card_mock');
  let redirectUrl: string | undefined;

  if (!payment) {
    // Switching from "pay at the clinic" to online: the old pending cash row is moot.
    await prisma.payment.updateMany({ where: { bookingHoldId: hold.id, status: 'pending' }, data: { status: 'failed' } });
    const session = await getPaymentProvider().createSession({
      bookingHoldId: hold.id,
      amountMinor: resolveChargeAmountMinor(hold),
      currency: 'KWD',
      method: 'card',
    });
    payment = (await prisma.payment.findUnique({ where: { id: session.paymentId } }))!;
    redirectUrl = session.redirectUrl;
    await prisma.bookingChange.create({
      data: { bookingId: hold.id, type: 'PAYMENT_STARTED', changedById: 'system', newData: { method: 'card', paymentId: payment.id, deadline: deadline.toISOString() } },
    });
  } else {
    redirectUrl = `/pay/${hold.id}`;
  }

  // Never shorten a hold; only stretch it to the payment deadline.
  await prisma.bookingHold.update({
    where: { id: hold.id },
    data: {
      status: hold.status === 'finalization_failed' ? hold.status : 'pending_payment',
      holdExpiresAt: deadline > hold.holdExpiresAt ? deadline : hold.holdExpiresAt,
    },
  });
  return { ok: true, payment, redirectUrl, deadline };
}

/**
 * Start payment and send the patient the link on WhatsApp — the bot's and
 * reception's way of asking for payment. The link opens the checkout page, so
 * it works on a phone that isn't logged in to the website.
 */
export async function requestPaymentOnWhatsApp(holdId: string): Promise<BeginResult> {
  const begun = await beginCardPayment(holdId);
  if (!begun.ok) return begun;
  await notifyPaymentLink(holdId, begun.deadline);
  await prisma.bookingChange.create({
    data: { bookingId: holdId, type: 'PAYMENT_LINK_SENT', changedById: 'system', newData: { deadline: begun.deadline.toISOString() } },
  });
  return begun;
}

export type CompleteResult =
  | { ok: true; outcome: 'confirmed'; finalize: Extract<FinalizeResult, { ok: true }> }
  | { ok: true; outcome: 'failed' }
  | { ok: true; outcome: 'refunded_late'; refundedMinor: number }
  | { ok: false; reason: 'payment_not_found' | 'finalization_failed'; message?: string };

/**
 * The gateway says this payment settled (or failed). Called by the simulated
 * checkout today and by the KNET return/notify handler later.
 */
export async function completePayment(paymentId: string, outcome: 'succeeded' | 'failed'): Promise<CompleteResult> {
  const payment = await prisma.payment.findUnique({ where: { id: paymentId } });
  if (!payment?.bookingHoldId) return { ok: false, reason: 'payment_not_found' };
  const hold = await prisma.bookingHold.findUnique({ where: { id: payment.bookingHoldId } });
  if (!hold) return { ok: false, reason: 'payment_not_found' };

  if (payment.status === 'succeeded' && hold.status === 'confirmed') {
    const done = await finalizeBooking(hold.id);
    return done.ok ? { ok: true, outcome: 'confirmed', finalize: done } : { ok: false, reason: 'finalization_failed' };
  }

  if (outcome === 'failed') {
    await prisma.payment.update({ where: { id: payment.id }, data: { status: 'failed' } });
    await prisma.bookingChange.create({ data: { bookingId: hold.id, type: 'PAYMENT_FAILED', changedById: 'system', newData: { paymentId } } });
    return { ok: true, outcome: 'failed' };
  }

  await prisma.payment.update({ where: { id: payment.id }, data: { status: 'succeeded', paidAt: new Date() } });
  await prisma.bookingChange.create({ data: { bookingId: hold.id, type: 'PAYMENT_SUCCEEDED', changedById: 'system', newData: { paymentId } } });

  // Money arrived after the booking was released (or cancelled): the slot may
  // belong to someone else now, so the safe answer is to give the money back.
  if (!ACTIVE.includes(hold.status) && hold.status !== 'confirmed') {
    const refundedMinor = await refundPayment(payment.id, payment.amountMinor, 'late_payment');
    return { ok: true, outcome: 'refunded_late', refundedMinor };
  }

  const finalized = await finalizeBooking(hold.id);
  if (!finalized.ok) {
    return { ok: false, reason: 'finalization_failed', message: 'message' in finalized ? finalized.message : finalized.reason };
  }
  return { ok: true, outcome: 'confirmed', finalize: finalized };
}

/** Record (and, if the gateway supports it, perform) a refund. Returns the amount refunded. */
export async function refundPayment(paymentId: string, amountMinor: number, reason: string, actor = 'system'): Promise<number> {
  const payment = await prisma.payment.findUnique({ where: { id: paymentId } });
  if (!payment || payment.status === 'pending' || payment.status === 'failed') return 0;
  const refundable = payment.amountMinor - payment.refundedMinor;
  const amount = Math.min(Math.max(0, amountMinor), refundable);
  if (amount <= 0) return 0;

  const provider = getPaymentProvider();
  const result = provider.refund ? await provider.refund(payment.id, amount) : { ok: true };
  await prisma.payment.update({
    where: { id: payment.id },
    data: { status: 'refunded', refundedMinor: payment.refundedMinor + amount, refundedAt: new Date() },
  });
  if (payment.bookingHoldId) {
    await prisma.bookingChange.create({
      data: {
        bookingId: payment.bookingHoldId,
        type: 'REFUNDED',
        changedById: actor,
        newData: { paymentId, amountMinor: amount, reason, gatewayOk: result.ok, ...(result.ok ? {} : { gatewayError: (result as { error?: string }).error }) },
      },
    });
  }
  return amount;
}

function paidOnline(holdId: string) {
  return prisma.payment.findFirst({
    where: { bookingHoldId: holdId, status: 'succeeded', method: { not: 'cash' } },
    orderBy: { createdAt: 'desc' },
  });
}

/**
 * What the patient would get back by cancelling now, in time — the amount
 * `refundForCancellation` will refund. Null when nothing was paid online.
 */
export async function previewCancellationRefund(hold: BookingHold): Promise<number | null> {
  const paid = hold.status === 'confirmed' ? await paidOnline(hold.id) : null;
  if (!paid) return null;
  const owed = refundAmountMinor(await policyForHold(hold), paid.amountMinor, true);
  return Math.min(owed, Math.max(0, paid.amountMinor - paid.refundedMinor));
}

/** Everything that was paid online, back to the patient: used when the clinic is the one cancelling. */
export async function refundInFull(hold: BookingHold, actor: string): Promise<number> {
  const paid = await paidOnline(hold.id);
  if (!paid) return 0;
  return refundPayment(paid.id, paid.amountMinor - paid.refundedMinor, 'cancelled_by_clinic', actor);
}

/** Refund owed when a confirmed booking is cancelled, per the booking policy. */
export async function refundForCancellation(hold: BookingHold, onTime: boolean): Promise<number> {
  const paid = await paidOnline(hold.id);
  if (!paid) return 0;
  const policy = await policyForHold(hold);
  return refundPayment(paid.id, refundAmountMinor(policy, paid.amountMinor, onTime), onTime ? 'cancelled_in_time' : 'cancelled_late');
}
