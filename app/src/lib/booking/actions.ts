import type { BookingHold } from '@prisma/client';
import { prisma } from '@/lib/db';
import { getDataProvider } from '@/lib/data';
import { cancellationTerms, policyForHold } from '@/lib/booking/policy';
import { refundForCancellation, refundInFull } from '@/lib/payments/checkout';
import { notifyBookingCancelled, notifyClinicCancelled } from '@/lib/notify';
import { queueCalendarSync } from '@/lib/calendar/sync';

/**
 * Cancel a booking: free the slot, update the appointment, close open payments, refund
 * per policy, write the timeline and audit entries, and tell the patient.
 *
 * Shared by the website's cancel route and the WhatsApp assistant so both do
 * exactly the same thing. Authorisation and the patient-facing policy cutoff
 * are the caller's job — this performs the cancellation it is asked for.
 */
export async function performCancellation(
  booking: BookingHold,
  actor: string,
  opts: { clinicInitiated?: boolean } = {},
): Promise<{ refundedMinor: number }> {
  await prisma.$transaction([
    // The overlap locks must go too, or the cancelled time stays unbookable.
    prisma.practitionerSlotLock.deleteMany({ where: { holdId: booking.id } }),
    prisma.bookingHold.update({ where: { id: booking.id }, data: { status: 'cancelled', activeSlotKey: null } }),
  ]);

  if (booking.appointmentId) {
    // Best effort: the slot is already released on our side, and a stale
    // "confirmed" in the chart is safer than leaving our own state ambiguous.
    await getDataProvider().updateAppointmentStatus(booking.appointmentId, 'cancelled').catch(() => {});
  }
  await prisma.payment.updateMany({ where: { bookingHoldId: booking.id, status: 'pending' }, data: { status: 'failed' } }).catch(() => {});

  // In time → the on-time share; staff cancelling inside the cutoff (patients can't) → the late share.
  // When the clinic is the one cancelling the patient did nothing wrong: they always get everything back.
  const onTime = opts.clinicInitiated ? true : cancellationTerms(await policyForHold(booking), booking.startAt).allowed;
  const refundedMinor =
    booking.status !== 'confirmed' ? 0 : opts.clinicInitiated ? await refundInFull(booking, actor) : await refundForCancellation(booking, onTime);
  await prisma.bookingChange.create({
    data: { bookingId: booking.id, type: opts.clinicInitiated ? 'CLINIC_CANCELLED' : 'CANCELLED', changedById: actor, newData: { refundedMinor, onTime } },
  });
  await prisma.auditLog
    .create({
      data: { actor, action: 'booking.cancelled', target: booking.id, metadata: JSON.stringify({ appointmentId: booking.appointmentId, refundedMinor }) },
    })
    .catch(() => undefined);
  if (booking.status === 'confirmed') void (opts.clinicInitiated ? notifyClinicCancelled(booking.id, refundedMinor) : notifyBookingCancelled(booking.id, refundedMinor));
  queueCalendarSync(booking.id);
  return { refundedMinor };
}

/** Pay at the clinic (or no payment needed): record it and confirm the booking now. */
export async function confirmWithoutOnlinePayment(holdId: string) {
  const { getPaymentProvider } = await import('@/lib/payments');
  const { resolveChargeAmountMinor } = await import('@/lib/payments/amount');
  const { finalizeBooking } = await import('@/lib/data/finalization');
  const hold = await prisma.bookingHold.findUnique({ where: { id: holdId } });
  if (!hold) return { ok: false as const, reason: 'hold_not_found' as const };
  // Checked before anything is created: a request awaiting approval must not even get a payment row.
  if (hold.approvalState === 'required' || hold.approvalState === 'requested') return { ok: false as const, reason: 'approval_pending' as const };
  const free = (hold.servicePriceSnapshot ?? 0) === 0;
  if (!free) {
    const existing = await prisma.payment.findFirst({ where: { bookingHoldId: hold.id } });
    if (!existing) {
      await getPaymentProvider().createSession({ bookingHoldId: hold.id, amountMinor: resolveChargeAmountMinor(hold), currency: 'KWD', method: 'cash' });
      await prisma.bookingHold.update({ where: { id: hold.id }, data: { status: 'pending_payment' } });
    }
  }
  return finalizeBooking(hold.id);
}
