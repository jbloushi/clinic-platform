import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/db';
import { beginCardPayment, completePayment } from '@/lib/payments/checkout';
import { finalizeBooking } from '@/lib/data/finalization';
import { confirmWithoutOnlinePayment } from '@/lib/booking/actions';
import { decideApproval, lapseUnanswered, requestApproval } from '@/lib/booking/approval';
import { performCancellation } from '@/lib/booking/actions';

/**
 * A booking for a service that needs approval is a request. Until it is approved it can
 * be neither paid nor confirmed, whichever door is used; the first answer wins; the slot
 * stays held while it waits and is released if declined or unanswered.
 */

const tag = Date.now();
const DOCTOR = 'mock-practitioner-1';
const doctorStaff = { id: 'staff-doc', role: 'doctor', practitionerId: DOCTOR };
const otherDoctor = { id: 'staff-other', role: 'doctor', practitionerId: 'mock-practitioner-2' };
const reception = { id: 'staff-rec', role: 'reception', practitionerId: null };
let ownerId: string;
const holdIds: string[] = [];
let day = 1;

async function newHold(over: { price?: number; state?: string | null } = {}) {
  const start = new Date(`2034-07-${String(day).padStart(2, '0')}T09:00:00.000Z`);
  day += 1;
  const hold = await prisma.bookingHold.create({
    data: {
      patientIdentityId: ownerId,
      practitionerId: DOCTOR,
      serviceId: `test-approval-service-${tag}`,
      startAt: start,
      endAt: new Date(start.getTime() + 20 * 60_000),
      status: 'held',
      approvalState: over.state === undefined ? 'required' : over.state,
      activeSlotKey: `${DOCTOR}|${start.toISOString()}`,
      holdExpiresAt: new Date(Date.now() + 30 * 60_000),
      servicePriceSnapshot: over.price ?? 2500,
      serviceNameSnapshot: 'Approval test service',
    },
  });
  await prisma.practitionerSlotLock.create({ data: { holdId: hold.id, specialistId: DOCTOR, slotBucketUtc: start } });
  holdIds.push(hold.id);
  return hold;
}
const fresh = (id: string) => prisma.bookingHold.findUniqueOrThrow({ where: { id } });

beforeAll(async () => {
  ownerId = (await prisma.patientIdentity.create({ data: { mobile: `test-approvals-${tag}`, firstName: 'Mona', lastName: 'Approvals' } })).id;
});

afterAll(async () => {
  await prisma.practitionerSlotLock.deleteMany({ where: { holdId: { in: holdIds } } });
  await prisma.payment.deleteMany({ where: { bookingHoldId: { in: holdIds } } });
  await prisma.bookingChange.deleteMany({ where: { bookingId: { in: holdIds } } });
  await prisma.bookingHold.deleteMany({ where: { id: { in: holdIds } } });
  await prisma.patientIdentity.delete({ where: { id: ownerId } });
});

describe('a booking that needs approval', () => {
  it('cannot be paid or confirmed before it is approved, by any route', async () => {
    const hold = await newHold();
    expect(await beginCardPayment(hold.id)).toMatchObject({ ok: false, reason: 'approval_required' });
    expect(await finalizeBooking(hold.id)).toMatchObject({ ok: false, reason: 'approval_pending' });
    expect(await confirmWithoutOnlinePayment(hold.id)).toMatchObject({ ok: false, reason: 'approval_pending' });
    expect(await prisma.payment.count({ where: { bookingHoldId: hold.id } })).toBe(0);
    expect((await fresh(hold.id)).status).toBe('held');
  });

  it('is requested once, with a deadline, and keeps its slot', async () => {
    const hold = await newHold();
    const first = await requestApproval(hold.id, ownerId);
    expect(first.ok && !first.alreadyRequested).toBe(true);
    const after = await fresh(hold.id);
    expect(after).toMatchObject({ status: 'pending_approval', approvalState: 'requested' });
    expect(after.approvalDeadlineAt).not.toBeNull();
    expect(after.holdExpiresAt.getTime()).toBe(after.approvalDeadlineAt!.getTime());
    expect(after.activeSlotKey).not.toBeNull();
    expect(await prisma.practitionerSlotLock.count({ where: { holdId: hold.id } })).toBe(1);

    const again = await requestApproval(hold.id, ownerId);
    expect(again.ok && again.alreadyRequested).toBe(true);
    expect(await requestApproval(hold.id, 'someone-else')).toMatchObject({ ok: false, reason: 'not_found' });
    // Still not payable while waiting (refused as not active: the request is not a live booking yet).
    expect(await beginCardPayment(hold.id)).toMatchObject({ ok: false });
    expect(await finalizeBooking(hold.id)).toMatchObject({ ok: false, reason: 'approval_pending' });
  });

  it('does not ask for approval on a booking that did not need it', async () => {
    const hold = await newHold({ state: null });
    expect(await requestApproval(hold.id, ownerId)).toMatchObject({ ok: false, reason: 'not_needed' });
  });

  it('is approved by its own doctor or by reception, never by another doctor', async () => {
    const hold = await newHold();
    await requestApproval(hold.id, ownerId);
    expect(await decideApproval({ holdId: hold.id, decision: 'approve', staff: otherDoctor })).toMatchObject({ ok: false, reason: 'forbidden' });
    expect((await fresh(hold.id)).status).toBe('pending_approval');

    expect(await decideApproval({ holdId: hold.id, decision: 'approve', staff: doctorStaff })).toEqual({ ok: true, outcome: 'approved' });
    const approved = await fresh(hold.id);
    expect(approved).toMatchObject({ status: 'pending_payment', approvalState: 'approved', approvalDecidedBy: 'staff:staff-doc' });
    expect(approved.activeSlotKey).not.toBeNull(); // still held for the patient
    expect(await prisma.payment.count({ where: { bookingHoldId: hold.id, status: 'pending' } })).toBe(1);

    // A second answer is refused and changes nothing.
    expect(await decideApproval({ holdId: hold.id, decision: 'decline', staff: reception })).toMatchObject({ ok: false, reason: 'already_decided' });
    expect((await fresh(hold.id)).approvalState).toBe('approved');
  });

  it('confirms once the patient has paid after approval', async () => {
    const hold = await newHold();
    await requestApproval(hold.id, ownerId);
    await decideApproval({ holdId: hold.id, decision: 'approve', staff: reception });
    const payment = await prisma.payment.findFirstOrThrow({ where: { bookingHoldId: hold.id } });
    const done = await completePayment(payment.id, 'succeeded');
    expect(done).toMatchObject({ ok: true, outcome: 'confirmed' });
    expect((await fresh(hold.id)).status).toBe('confirmed');
  });

  it('is confirmed straight away on approval when there is nothing to pay', async () => {
    const hold = await newHold({ price: 0 });
    await requestApproval(hold.id, ownerId);
    expect(await decideApproval({ holdId: hold.id, decision: 'approve', staff: doctorStaff })).toEqual({ ok: true, outcome: 'confirmed' });
    expect((await fresh(hold.id)).status).toBe('confirmed');
  });

  it('releases the slot when declined', async () => {
    const hold = await newHold();
    await requestApproval(hold.id, ownerId);
    expect(await decideApproval({ holdId: hold.id, decision: 'decline', staff: doctorStaff, note: 'Fully booked' })).toEqual({ ok: true, outcome: 'declined' });
    const after = await fresh(hold.id);
    expect(after).toMatchObject({ status: 'cancelled', approvalState: 'declined', approvalNote: 'Fully booked', activeSlotKey: null });
    expect(await prisma.practitionerSlotLock.count({ where: { holdId: hold.id } })).toBe(0);
  });

  it('lets only one of two simultaneous answers win', async () => {
    const hold = await newHold();
    await requestApproval(hold.id, ownerId);
    const results = await Promise.all([
      decideApproval({ holdId: hold.id, decision: 'approve', staff: doctorStaff }),
      decideApproval({ holdId: hold.id, decision: 'decline', staff: reception }),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok)).toHaveLength(1);
  });

  it('releases a request nobody answered, and leaves one still within its time alone', async () => {
    const stale = await newHold();
    const waiting = await newHold();
    await requestApproval(stale.id, ownerId);
    await requestApproval(waiting.id, ownerId);
    await prisma.bookingHold.update({ where: { id: stale.id }, data: { approvalDeadlineAt: new Date(Date.now() - 60_000) } });

    expect(await lapseUnanswered()).toBeGreaterThanOrEqual(1);
    expect(await fresh(stale.id)).toMatchObject({ status: 'expired', approvalState: 'lapsed', activeSlotKey: null });
    expect(await prisma.practitionerSlotLock.count({ where: { holdId: stale.id } })).toBe(0);
    expect((await fresh(waiting.id)).status).toBe('pending_approval');
    // A request that has lapsed can no longer be approved.
    expect(await decideApproval({ holdId: stale.id, decision: 'approve', staff: reception })).toMatchObject({ ok: false });
  });
});

describe('a visit the clinic cancels', () => {
  async function paidVisit(hoursAway: number) {
    const start = new Date(Date.now() + hoursAway * 3_600_000);
    const hold = await prisma.bookingHold.create({
      data: {
        patientIdentityId: ownerId,
        practitionerId: DOCTOR,
        serviceId: `test-approval-service-${tag}`,
        startAt: start,
        endAt: new Date(start.getTime() + 20 * 60_000),
        status: 'confirmed',
        activeSlotKey: `${DOCTOR}|${start.toISOString()}|${hoursAway}`,
        holdExpiresAt: new Date(Date.now() + 3_600_000),
        servicePriceSnapshot: 2500,
      },
    });
    holdIds.push(hold.id);
    const payment = await prisma.payment.create({
      data: { bookingHoldId: hold.id, patientId: ownerId, amountMinor: 2500, currency: 'KWD', method: 'card_mock', status: 'succeeded', paidAt: new Date() },
    });
    return { hold, payment };
  }

  it('refunds everything even inside the cut-off, where a patient cancelling would get nothing back', async () => {
    const patientSide = await paidVisit(3);
    const patientRefund = await performCancellation(patientSide.hold, `patient:${ownerId}`);
    expect(patientRefund.refundedMinor).toBe(0); // late cancellation under the default policy

    const clinicSide = await paidVisit(5);
    const result = await performCancellation(clinicSide.hold, 'staff:staff-doc', { clinicInitiated: true });
    expect(result.refundedMinor).toBe(2500);
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: clinicSide.payment.id } })).refundedMinor).toBe(2500);
    expect((await prisma.bookingHold.findUniqueOrThrow({ where: { id: clinicSide.hold.id } })).status).toBe('cancelled');
    const change = await prisma.bookingChange.findFirstOrThrow({ where: { bookingId: clinicSide.hold.id, type: 'CLINIC_CANCELLED' } });
    expect(change.changedById).toBe('staff:staff-doc');
  });
});
