import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { getSession } from '@/lib/auth/session';
import { getPaymentProvider } from '@/lib/payments';
import { resolveChargeAmountMinor } from '@/lib/payments/amount';
import { finalizeRequestSchema as bodySchema } from '@/lib/payments/finalize-request';
import { finalizeBooking } from '@/lib/data/finalization';
import { policyForHold } from '@/lib/booking/policy';
import { beginCardPayment } from '@/lib/payments/checkout';

/**
 * Pays for and finalizes a hold. Amount is always read from
 * `BookingHold.servicePriceSnapshot` — a client-supplied amount is never
 * trusted, since that snapshot is the only value that was actually shown to
 * the patient before they agreed to pay.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session.patient) return NextResponse.json({ error: 'auth_required' }, { status: 401 });

  const parsed = bodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'invalid_input' }, { status: 400 });

  const { id } = await params;
  const hold = await prisma.bookingHold.findUnique({ where: { id } });
  if (!hold || hold.patientIdentityId !== session.patient.id) {
    return NextResponse.json({ error: 'not_found' }, { status: 404 });
  }

  if (hold.status === 'confirmed') {
    return NextResponse.json({ ok: true, status: 'confirmed', openemrAppointmentId: hold.openemrAppointmentId });
  }
  if (hold.status !== 'held' && hold.status !== 'pending_payment' && hold.status !== 'finalization_failed') {
    return NextResponse.json({ error: 'hold_not_active', status: hold.status }, { status: 409 });
  }
  if (hold.holdExpiresAt < new Date() && hold.status !== 'finalization_failed') {
    return NextResponse.json({ error: 'hold_expired' }, { status: 409 });
  }

  const policy = await policyForHold(hold);
  const free = (hold.servicePriceSnapshot ?? 0) === 0;

  if (parsed.data.paymentMethod === 'cash') {
    if (policy.paymentRequired && !policy.allowPayAtClinic && !free) {
      return NextResponse.json({ error: 'pay_at_clinic_not_allowed' }, { status: 409 });
    }
    // Pay at the clinic: one pending cash row, then confirm — the slot is real now.
    const existing = await prisma.payment.findFirst({ where: { bookingHoldId: hold.id }, orderBy: { createdAt: 'desc' } });
    if (!existing) {
      const created = await getPaymentProvider().createSession({
        bookingHoldId: hold.id,
        amountMinor: resolveChargeAmountMinor(hold),
        currency: 'KWD',
        method: 'cash',
      });
      await prisma.bookingHold.update({ where: { id: hold.id }, data: { status: 'pending_payment' } });
      await prisma.bookingChange.create({
        data: { bookingId: hold.id, type: 'PAYMENT_STARTED', newData: { method: 'cash', status: created.status } },
      });
    }
  } else if (!free) {
    // Online payment: unless it already settled, send the patient to the
    // gateway. The booking is confirmed when the gateway reports success
    // (completePayment), not here.
    const settled = await prisma.payment.findFirst({ where: { bookingHoldId: hold.id, status: 'succeeded' } });
    if (!settled) {
      const begun = await beginCardPayment(hold.id);
      if (!begun.ok) {
        return NextResponse.json({ error: begun.reason }, { status: begun.reason === 'hold_expired' ? 409 : 400 });
      }
      if (begun.payment.status !== 'succeeded') {
        return NextResponse.json({
          ok: true,
          status: 'pending_payment',
          redirectUrl: begun.redirectUrl ?? `/pay/${hold.id}`,
          payBy: begun.deadline.toISOString(),
        });
      }
    }
  }

  const result = await finalizeBooking(hold.id);
  if (!result.ok) {
    const status = result.reason === 'payment_pending' ? 402 : result.reason === 'hold_not_found' ? 404 : 409;
    return NextResponse.json({ error: result.reason }, { status });
  }

  return NextResponse.json({
    ok: true,
    status: result.hold.status,
    openemrAppointmentId: result.hold.openemrAppointmentId,
  });
}
