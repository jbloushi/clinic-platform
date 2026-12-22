import { clinicDayKey } from '@/lib/clinic-time';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { getSession } from '@/lib/auth/session';
import { getDataProvider } from '@/lib/data';
import { getBookableService } from '@/lib/data/service-catalog';
import { rescheduleBookingHold } from '@/lib/data/reschedule';
import { cancellationTerms, countReschedules, policyForHold, rescheduleTerms } from '@/lib/booking/policy';
import { performCancellation } from '@/lib/booking/actions';

const bodySchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('cancel') }),
  z.object({
    action: z.literal('reschedule'),
    start: z.string().datetime(),
    end: z.string().datetime(),
  }),
]);

/** Statuses a booking can still be moved or called off from. */
const CHANGEABLE = new Set(['held', 'pending_approval', 'pending_payment', 'confirmed']);

/**
 * Cancel or reschedule a booking.
 *
 * Both release the original slot but keep the row: the visit still happened as a
 * decision, and billing and audit both need it. Rescheduling here only moves the
 * time; `rescheduleBookingHold` does the work, and reports `paymentRequired` when
 * the visit hasn't been paid for yet, in which case it stays unconfirmed.
 */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await getSession();
  const staff = session.staff;
  const patient = session.patient;
  if (!staff && !patient) return NextResponse.json({ error: 'auth_required' }, { status: 401 });

  const parsed = bodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'invalid_input' }, { status: 400 });

  const booking = await prisma.bookingHold.findUnique({ where: { id } });
  if (!booking) return NextResponse.json({ error: 'not_found' }, { status: 404 });

  // Reception and admin act on anyone's booking; a patient only on their own.
  // Same 404 either way — "exists but isn't yours" is not something to confirm.
  const staffMayChange = staff ? ['reception', 'admin', 'doctor'].includes(staff.role) : false;
  const isOwner = patient ? booking.patientIdentityId === patient.id : false;
  if (!staffMayChange && !isOwner) return NextResponse.json({ error: 'not_found' }, { status: 404 });

  if (!CHANGEABLE.has(booking.status)) {
    return NextResponse.json({ error: 'not_changeable', status: booking.status }, { status: 409 });
  }
  // A visit already in progress or past is reception's to settle in person.
  if (booking.startAt.getTime() <= Date.now()) {
    return NextResponse.json({ error: 'already_started' }, { status: 409 });
  }

  const actor = staff ? `staff:${staff.id}` : `patient:${patient!.id}`;
  const dp = getDataProvider();

  // Booking policy binds patients acting on their own booking; staff can
  // always act (and are audited below).
  // A request that hasn't been approved has nothing paid on it, so the cut-off doesn't apply.
  if (!staffMayChange && booking.status !== 'pending_approval') {
    const policy = await policyForHold(booking);
    const terms =
      parsed.data.action === 'cancel'
        ? cancellationTerms(policy, booking.startAt)
        : rescheduleTerms(policy, booking.startAt, await countReschedules(booking));
    if (!terms.allowed) {
      return NextResponse.json(
        {
          error: 'policy_violation',
          reason: terms.reason,
          cutoffHours: terms.reason === 'past_cutoff' ? terms.cutoffHours : undefined,
          maxReschedules: terms.reason === 'too_many_reschedules' ? terms.maxReschedules : undefined,
        },
        { status: 422 },
      );
    }
  }

  if (parsed.data.action === 'cancel') {
    const { refundedMinor } = await performCancellation(booking, actor);
    return NextResponse.json({ ok: true, status: 'cancelled', refundedMinor });
  }

  // ---- reschedule ----
  const { start, end } = parsed.data;
  if (new Date(start).getTime() <= Date.now()) {
    return NextResponse.json({ error: 'start_in_past' }, { status: 400 });
  }

  const service = await getBookableService(booking.serviceId);
  const practitionerId = booking.practitionerId;

  // The new time must be genuinely open for the same specialist — a reschedule
  // keeps the doctor, so there's no candidate pool to fall back through.
  const day = clinicDayKey(start);
  const slots = await dp
    .getAvailableSlots(practitionerId, day, day, service?.durationMinutes, {
      branchId: booking.branchId ?? undefined,
      serviceId: booking.serviceId,
    })
    .catch(() => []);
  const openForSlot = slots.some((slot) => slot.available && slot.start === start && slot.end === end);
  if (!openForSlot) return NextResponse.json({ error: 'slot_conflict' }, { status: 409 });

  const result = await rescheduleBookingHold({ currentHoldId: booking.id, startAt: new Date(start), endAt: new Date(end), actor });
  if (!result.ok) {
    if (result.reason === 'policy_violation') {
      return NextResponse.json({ error: 'policy_violation', details: result.details }, { status: 422 });
    }
    if (result.reason === 'no_availability') return NextResponse.json({ error: 'slot_conflict' }, { status: 409 });
    return NextResponse.json({ error: result.reason, details: 'details' in result ? result.details : undefined }, { status: 409 });
  }

  await audit(actor, 'booking.rescheduled', result.hold.id, {
    from: booking.id,
    previousStart: booking.startAt.toISOString(),
    start,
    appointmentId: result.hold.appointmentId,
  });

  return NextResponse.json({ ok: true, bookingId: result.hold.id, paymentRequired: result.paymentRequired });
}

async function audit(actor: string, action: string, target: string, metadata: unknown) {
  await prisma.auditLog
    .create({ data: { actor, action, target, metadata: JSON.stringify(metadata) } })
    .catch(() => undefined);
}
