import type { BookingHold } from '@prisma/client';
import { prisma } from '@/lib/db';
import { getDataProvider } from '@/lib/data';
import { ensureEmrPatientIdForBooking } from './patient-link';
import { notifyBookingConfirmed } from '@/lib/notify';
import { queueCalendarSync } from '@/lib/calendar/sync';
import { policyForHold } from '@/lib/booking/policy';

/**
 * The step that turns a paid (or pay-later) hold into a real
 * appointment. Idempotent by design: it's called once right after payment,
 * and again by `retryFinalization` whenever a previous attempt failed after
 * payment succeeded — a state that must never be resolved by charging twice
 * or silently losing the appointment.
 */

export type FinalizeResult =
  | { ok: true; hold: BookingHold }
  | { ok: false; reason: 'hold_not_found' }
  | { ok: false; reason: 'hold_not_active'; status: string }
  | { ok: false; reason: 'payment_pending' }
  | { ok: false; reason: 'approval_pending' }
  | { ok: false; reason: 'finalization_failed'; message: string };

/**
 * Verifies payment, then writes the appointment. Never re-runs the EMR call once a
 * `confirmed` hold already carries an `appointmentId` — that pairing is
 * the idempotency check, not a status flag alone, so a hold that somehow
 * reached `confirmed` without an appointment id (shouldn't happen, but cheap
 * to guard) still gets one attempt.
 */
export async function finalizeBooking(holdId: string): Promise<FinalizeResult> {
  const hold = await prisma.bookingHold.findUnique({ where: { id: holdId } });
  if (!hold) return { ok: false, reason: 'hold_not_found' };

  if (hold.status === 'confirmed' && hold.appointmentId) {
    return { ok: true, hold };
  }
  if (hold.status === 'cancelled' || hold.status === 'expired') {
    return { ok: false, reason: 'hold_not_active', status: hold.status };
  }
  // A booking that needs a doctor's or reception's yes cannot be confirmed by any route until it has one.
  if (hold.approvalState === 'required' || hold.approvalState === 'requested') {
    return { ok: false, reason: 'approval_pending' };
  }

  // Cash is pay-at-clinic: the appointment is real the moment the slot is
  // reserved, same as the old route. Card must have actually settled.
  const payment = await prisma.payment.findFirst({
    where: { bookingHoldId: holdId },
    orderBy: { createdAt: 'desc' },
  });
  // Pay-at-clinic only counts when the booking policy offers it (or doesn't
  // require payment at all); the finalize route refuses it otherwise, this is
  // the backstop for any other caller.
  const policy = await policyForHold(hold);
  const payLaterAllowed = policy.allowPayAtClinic || !policy.paymentRequired;
  const paymentSatisfied =
    (hold.servicePriceSnapshot ?? 0) === 0 ||
    payment?.status === 'succeeded' ||
    (payment?.method === 'cash' && payLaterAllowed);
  if (!paymentSatisfied) return { ok: false, reason: 'payment_pending' };

  await prisma.bookingChange.create({
    data: { bookingId: hold.id, type: 'FINALIZATION_STARTED', newData: { status: hold.status } },
  });

  if (!hold.patientIdentityId) {
    return await failFinalization(hold, 'missing_patient_identity');
  }
  const chartPatientId = await ensureEmrPatientIdForBooking({ patientIdentityId: hold.patientIdentityId, dependentId: hold.dependentId }).catch(() => null);
  if (!chartPatientId) {
    return await failFinalization(hold, 'patient_registration_failed');
  }

  const dp = getDataProvider();
  try {
    const appt = await dp.createAppointment({
      patientId: chartPatientId,
      practitionerId: hold.practitionerId,
      facilityId: hold.facilityId ?? undefined,
      start: hold.startAt.toISOString(),
      end: hold.endAt.toISOString(),
      reason: hold.reason ?? undefined,
      status: 'confirmed',
    });

    const confirmed = await prisma.bookingHold.update({
      where: { id: hold.id },
      data: { status: 'confirmed', appointmentId: appt.id },
    });
    await prisma.bookingChange.create({
      data: { bookingId: hold.id, type: 'CONFIRMED', newData: { appointmentId: appt.id } },
    });
    // Only this branch transitions a hold to confirmed, so the message goes out
    // once per booking even though finalizeBooking itself is retried.
    void notifyBookingConfirmed(confirmed.id);
    queueCalendarSync(confirmed.id);
    return { ok: true, hold: confirmed };
  } catch (e: any) {
    return await failFinalization(hold, e?.message ?? String(e));
  }
}

async function failFinalization(hold: BookingHold, message: string): Promise<FinalizeResult> {
  await prisma.bookingHold.update({ where: { id: hold.id }, data: { status: 'finalization_failed' } });
  await prisma.bookingChange.create({
    data: { bookingId: hold.id, type: 'FINALIZATION_FAILED', newData: { message } },
  });
  return { ok: false, reason: 'finalization_failed', message };
}

/** Same function, safe to call again — see the idempotency check above. */
export const retryFinalization = finalizeBooking;

