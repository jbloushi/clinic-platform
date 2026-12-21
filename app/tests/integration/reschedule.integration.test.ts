import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/db';
import { rescheduleBookingHold } from '@/lib/data/reschedule';

/**
 * Branch/doctor/service-changing reschedule against real Prisma/MySQL —
 * proves the create-new-before-cancel-old ordering (a failed reschedule
 * leaves the original booking untouched), payment carryover when the price
 * doesn't change, and the no-op guard for a same-doctor/same-instant request.
 */

// Real mock-provider practitioner ids (see src/lib/data/mock/provider.ts) —
// `createPractitionerSelectedBookingHold` resolves the doctor through the
// EMR provider for its active-in-EMR check, so a synthetic id that isn't in
// the mock roster fails validation before ever reaching the reschedule logic
// under test. -3/-4 are unused by the seed-offerings.ts fixtures.
const SPECIALIST_A = 'mock-practitioner-3';
const SPECIALIST_B = 'mock-practitioner-4';
let branchId: string;
let departmentId: string;
let serviceId: string;
let patientIdentityId: string;

beforeAll(async () => {
  const branch = await prisma.branch.create({
    data: {
      slug: `test-reschedule-branch-${Date.now()}`,
      openemrFacilityId: 910000 + Math.floor(Math.random() * 9000),
      nameEn: 'Reschedule Test Branch',
      nameAr: 'Reschedule Test Branch',
      areaEn: 'Test',
      areaAr: 'Test',
      published: true,
    },
  });
  branchId = branch.id;

  const department = await prisma.department.create({
    data: {
      slug: `test-reschedule-department-${Date.now()}`,
      nameEn: 'Reschedule Test Department',
      nameAr: 'Reschedule Test Department',
      summaryEn: 'Test',
      summaryAr: 'Test',
      published: true,
    },
  });
  departmentId = department.id;

  const service = await prisma.service.create({
    data: {
      name: 'Reschedule Test Service',
      slug: `test-reschedule-service-${Date.now()}`,
      durationMinutes: 20,
      priceMinor: 1500,
      active: true,
    },
  });
  serviceId = service.id;

  await prisma.serviceBranch.create({ data: { serviceId, branchId, active: true, publishedOnWeb: true } });
  await prisma.serviceDepartment.create({ data: { serviceId, departmentId, isPrimary: true, active: true } });

  for (const uuid of [SPECIALIST_A, SPECIALIST_B]) {
    await prisma.practitionerBranch.create({ data: { specialistOpenemrUuid: uuid, branchId, active: true } });
    await prisma.practitionerOffering.create({
      data: {
        specialistOpenemrUuid: uuid,
        serviceId,
        departmentId,
        branchId,
        active: true,
        publishedOnWeb: true,
        allowAutoAssignment: true,
        allowPatientChoice: true,
      },
    });
  }

  const identity = await prisma.patientIdentity.create({
    data: { mobile: `test-reschedule-${Date.now()}`, firstName: 'Test', lastName: 'Reschedule' },
  });
  patientIdentityId = identity.id;

  await prisma.assignmentSettings.upsert({
    where: { id: 'singleton' },
    create: { id: 'singleton', slotQuantumMinutes: 5, holdDurationMinutes: 15 },
    update: { slotQuantumMinutes: 5, holdDurationMinutes: 15 },
  });
});

afterAll(async () => {
  const holdIds = (await prisma.bookingHold.findMany({ where: { branchId }, select: { id: true } })).map((h) => h.id);
  await prisma.bookingChange.deleteMany({ where: { bookingId: { in: holdIds } } });
  await prisma.payment.deleteMany({ where: { bookingHoldId: { in: holdIds } } });
  await prisma.practitionerSlotLock.deleteMany({ where: { hold: { branchId } } });
  await prisma.bookingHold.deleteMany({ where: { branchId } });
  await prisma.practitionerOffering.deleteMany({ where: { branchId } });
  await prisma.practitionerBranch.deleteMany({ where: { specialistOpenemrUuid: { in: [SPECIALIST_A, SPECIALIST_B] } } });
  await prisma.serviceDepartment.deleteMany({ where: { serviceId } });
  await prisma.serviceBranch.deleteMany({ where: { serviceId } });
  await prisma.service.delete({ where: { id: serviceId } });
  await prisma.department.delete({ where: { id: departmentId } });
  await prisma.branch.delete({ where: { id: branchId } });
  await prisma.patientIdentity.delete({ where: { id: patientIdentityId } });
});

async function createConfirmedPaidHold(
  startAt: Date,
  endAt: Date,
  payment: { method: string; status: string } = { method: 'card_mock', status: 'succeeded' },
) {
  const hold = await prisma.bookingHold.create({
    data: {
      patientIdentityId,
      practitionerOpenemrId: SPECIALIST_A,
      serviceId,
      branchId,
      startAt,
      endAt,
      status: 'confirmed',
      holdExpiresAt: new Date(startAt.getTime() - 60_000),
      servicePriceSnapshot: 1500,
      serviceDurationSnapshot: 20,
      openemrAppointmentId: `mock-appointment-preexisting-${startAt.getTime()}`,
    },
  });
  await prisma.payment.create({
    data: {
      bookingHoldId: hold.id,
      patientId: patientIdentityId,
      amountMinor: 1500,
      currency: 'KWD',
      method: payment.method,
      status: payment.status,
    },
  });
  return hold;
}

describe('rescheduleBookingHold', () => {
  it('changes doctor, carries the existing payment forward, and auto-confirms when the price is unchanged', async () => {
    const original = await createConfirmedPaidHold(
      new Date('2031-03-03T09:00:00.000Z'),
      new Date('2031-03-03T09:20:00.000Z'),
    );

    const result = await rescheduleBookingHold({
      currentHoldId: original.id,
      specialistOpenemrUuid: SPECIALIST_B,
      departmentId,
      startAt: new Date('2031-03-04T10:00:00.000Z'),
      endAt: new Date('2031-03-04T10:20:00.000Z'),
      // Staff actor: these cover payment carry-over, and fixtures sit outside the patient booking window.
      actor: `staff:integration-test`,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('unreachable');
    expect(result.paymentRequired).toBe(false);
    expect(result.hold.status).toBe('confirmed');
    expect(result.hold.practitionerOpenemrId).toBe(SPECIALIST_B);
    expect(result.hold.openemrAppointmentId).toBeTruthy();

    const oldHold = await prisma.bookingHold.findUniqueOrThrow({ where: { id: original.id } });
    expect(oldHold.status).toBe('cancelled');
    expect(oldHold.activeSlotKey).toBeNull();

    const oldLocks = await prisma.practitionerSlotLock.count({ where: { holdId: original.id } });
    expect(oldLocks).toBe(0);

    // Exactly one payment, now pointing at the new hold — not a second charge.
    const payments = await prisma.payment.findMany({ where: { bookingHoldId: { in: [original.id, result.hold.id] } } });
    expect(payments).toHaveLength(1);
    expect(payments[0].bookingHoldId).toBe(result.hold.id);

    const oldChanges = await prisma.bookingChange.findMany({ where: { bookingId: original.id } });
    expect(oldChanges.some((c) => c.type === 'PRACTITIONER_CHANGED')).toBe(true);
    expect(oldChanges.some((c) => c.type === 'RESCHEDULED')).toBe(true);
  });

  it('leaves the original hold completely untouched when the replacement cannot be created', async () => {
    const original = await createConfirmedPaidHold(
      new Date('2031-03-05T09:00:00.000Z'),
      new Date('2031-03-05T09:20:00.000Z'),
    );

    // No offering exists for this service/branch combination with a bogus
    // department, so creating the replacement fails before the original is touched.
    const result = await rescheduleBookingHold({
      currentHoldId: original.id,
      specialistOpenemrUuid: 'nonexistent-practitioner',
      departmentId,
      startAt: new Date('2031-03-06T09:00:00.000Z'),
      endAt: new Date('2031-03-06T09:20:00.000Z'),
      // Staff actor: these cover payment carry-over, and fixtures sit outside the patient booking window.
      actor: `staff:integration-test`,
    });

    expect(result.ok).toBe(false);

    const stillThere = await prisma.bookingHold.findUniqueOrThrow({ where: { id: original.id } });
    expect(stillThere.status).toBe('confirmed');
    expect(stillThere.practitionerOpenemrId).toBe(SPECIALIST_A);
  });

  // Pay-at-clinic is off by default (online payment is required), so a cash payment that is still
  // pending only counts as "already committed" where the booking policy allows paying at the clinic.
  // These two tests pin both sides of that rule.
  describe('a still-pending cash payment', () => {
    const move = (original: { id: string }, day: string) =>
      rescheduleBookingHold({
        currentHoldId: original.id,
        startAt: new Date(`2031-03-${day}T09:00:00.000Z`),
        endAt: new Date(`2031-03-${day}T09:20:00.000Z`),
        // Staff actor: these cover payment carry-over, and fixtures sit outside the patient booking window.
        actor: `staff:integration-test`,
      });

    it('is carried forward and confirms without asking to pay again, where the policy allows paying at the clinic', async () => {
      // Cash bookings confirm immediately (paid at reception) with the Payment row left at
      // status:'pending' — this regressed once already: the carryover logic looked only for
      // status:'succeeded' and silently fell back to an unfinalized hold while still claiming
      // paymentRequired:false.
      const override = await prisma.bookingPolicy.create({
        data: { scope: 'SERVICE', scopeId: serviceId, active: true, allowPayAtClinic: true, note: 'integration test' },
      });
      try {
        const original = await createConfirmedPaidHold(
          new Date('2031-03-09T09:00:00.000Z'),
          new Date('2031-03-09T09:20:00.000Z'),
          { method: 'cash', status: 'pending' },
        );

        const result = await move(original, '10');

        expect(result.ok).toBe(true);
        if (!result.ok) throw new Error('unreachable');
        expect(result.paymentRequired).toBe(false);
        expect(result.hold.status).toBe('confirmed');
        expect(result.hold.openemrAppointmentId).toBeTruthy();

        const payments = await prisma.payment.findMany({ where: { bookingHoldId: { in: [original.id, result.hold.id] } } });
        expect(payments).toHaveLength(1);
        expect(payments[0].bookingHoldId).toBe(result.hold.id);
        expect(payments[0].status).toBe('pending'); // still owed at reception — reschedule doesn't fabricate a charge succeeding
      } finally {
        await prisma.bookingPolicy.delete({ where: { id: override.id } });
      }
    });

    it('is not treated as paid where the policy requires online payment — the new slot must be paid for', async () => {
      const original = await createConfirmedPaidHold(
        new Date('2031-03-11T09:00:00.000Z'),
        new Date('2031-03-11T09:20:00.000Z'),
        { method: 'cash', status: 'pending' },
      );

      const result = await move(original, '12');

      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error('unreachable');
      expect(result.paymentRequired).toBe(true);
      expect(result.hold.status).not.toBe('confirmed');
      expect(result.hold.openemrAppointmentId).toBeFalsy();
    });
  });

  // The same-doctor page used to have its own copy of this logic that always wrote `confirmed`.
  describe('moving only the time', () => {
    const at = (day: string, time = '09:00') => new Date(`2031-04-${day}T${time}:00.000Z`);
    const move = (id: string, day: string) =>
      rescheduleBookingHold({ currentHoldId: id, startAt: at(day), endAt: at(day, '09:20'), actor: 'staff:integration-test' });

    it('does not confirm a visit that has not been paid for', async () => {
      const original = await createConfirmedPaidHold(at('01'), at('01', '09:20'), { method: 'card_mock', status: 'pending' });
      const payBy = new Date(Date.now() + 90 * 60_000);
      await prisma.bookingHold.update({ where: { id: original.id }, data: { status: 'pending_payment', openemrAppointmentId: null, holdExpiresAt: payBy } });

      const result = await move(original.id, '02');
      if (!result.ok) throw new Error(result.reason);
      expect(result.paymentRequired).toBe(true);
      expect(result.hold.status).toBe('held');
      expect(result.hold.openemrAppointmentId).toBeFalsy();
      expect(result.hold.servicePriceSnapshot).toBe(1500);
      expect(Math.abs(result.hold.holdExpiresAt.getTime() - payBy.getTime())).toBeLessThan(1000);
      const old = await prisma.payment.findFirstOrThrow({ where: { bookingHoldId: original.id } });
      expect(old.status).toBe('failed');
    });

    it('keeps a paid visit paid and locks the new time, even after a price rise', async () => {
      const original = await createConfirmedPaidHold(at('03'), at('03', '09:20'));
      await prisma.service.update({ where: { id: serviceId }, data: { priceMinor: 9000 } });
      try {
        const result = await move(original.id, '04');
        if (!result.ok) throw new Error(result.reason);
        expect(result.paymentRequired).toBe(false);
        expect(result.hold.status).toBe('confirmed');
        expect(result.hold.servicePriceSnapshot).toBe(1500);
        expect(await prisma.practitionerSlotLock.count({ where: { holdId: result.hold.id } })).toBeGreaterThan(0);
        const payments = await prisma.payment.findMany({ where: { bookingHoldId: { in: [original.id, result.hold.id] } } });
        expect(payments.map((p) => [p.bookingHoldId, p.status])).toEqual([[result.hold.id, 'succeeded']]);
      } finally {
        await prisma.service.update({ where: { id: serviceId }, data: { priceMinor: 1500 } });
      }
    });

    it('confirms a free visit that never had a payment', async () => {
      const original = await createConfirmedPaidHold(at('05'), at('05', '09:20'));
      await prisma.payment.deleteMany({ where: { bookingHoldId: original.id } });
      await prisma.bookingHold.update({ where: { id: original.id }, data: { servicePriceSnapshot: 0 } });
      const result = await move(original.id, '06');
      expect(result).toMatchObject({ ok: true, paymentRequired: false, hold: { status: 'confirmed' } });
    });

    it('keeps an auto-assigned doctor that patients may not pick themselves', async () => {
      const original = await createConfirmedPaidHold(at('07'), at('07', '09:20'));
      await prisma.bookingHold.update({ where: { id: original.id }, data: { assignmentMode: 'AUTO' } });
      const autoOnly = { where: { branchId, specialistOpenemrUuid: SPECIALIST_A } };
      await prisma.practitionerOffering.updateMany({ ...autoOnly, data: { allowPatientChoice: false } });
      try {
        const result = await move(original.id, '08');
        expect(result).toMatchObject({ ok: true, hold: { practitionerOpenemrId: SPECIALIST_A, assignmentMode: 'AUTO', status: 'confirmed' } });
      } finally {
        await prisma.practitionerOffering.updateMany({ ...autoOnly, data: { allowPatientChoice: true } });
      }
    });
  });

  it('refunds the first payment when a paid visit moves to a service with a different price', async () => {
    const dearer = await prisma.service.create({
      data: { name: 'Reschedule Test Dearer Service', slug: `test-reschedule-dearer-${Date.now()}`, durationMinutes: 20, priceMinor: 4000, active: true },
    });
    await prisma.serviceBranch.create({ data: { serviceId: dearer.id, branchId, active: true, publishedOnWeb: true } });
    await prisma.serviceDepartment.create({ data: { serviceId: dearer.id, departmentId, isPrimary: true, active: true } });
    await prisma.practitionerOffering.create({
      data: { specialistOpenemrUuid: SPECIALIST_A, serviceId: dearer.id, departmentId, branchId, active: true, publishedOnWeb: true, allowAutoAssignment: true, allowPatientChoice: true },
    });
    try {
      const original = await createConfirmedPaidHold(new Date('2031-05-03T09:00:00.000Z'), new Date('2031-05-03T09:20:00.000Z'));
      const result = await rescheduleBookingHold({
        currentHoldId: original.id,
        serviceId: dearer.id,
        departmentId,
        specialistOpenemrUuid: SPECIALIST_A,
        startAt: new Date('2031-05-04T09:00:00.000Z'),
        endAt: new Date('2031-05-04T09:20:00.000Z'),
        actor: 'staff:integration-test',
      });
      if (!result.ok) throw new Error(result.reason);
      // The new price must be paid; the old payment is already on its way back.
      expect(result.paymentRequired).toBe(true);
      expect(result.hold.servicePriceSnapshot).toBe(4000);
      const first = await prisma.payment.findFirstOrThrow({ where: { bookingHoldId: original.id } });
      expect(first).toMatchObject({ status: 'refunded', refundedMinor: 1500 });
    } finally {
      const ids = (await prisma.bookingHold.findMany({ where: { serviceId: dearer.id }, select: { id: true } })).map((h) => h.id);
      await prisma.bookingChange.deleteMany({ where: { bookingId: { in: ids } } });
      await prisma.payment.deleteMany({ where: { bookingHoldId: { in: ids } } });
      await prisma.practitionerSlotLock.deleteMany({ where: { hold: { serviceId: dearer.id } } });
      await prisma.bookingHold.deleteMany({ where: { serviceId: dearer.id } });
      await prisma.practitionerOffering.deleteMany({ where: { serviceId: dearer.id } });
      await prisma.serviceDepartment.deleteMany({ where: { serviceId: dearer.id } });
      await prisma.serviceBranch.deleteMany({ where: { serviceId: dearer.id } });
      await prisma.service.delete({ where: { id: dearer.id } });
    }
  });

  it('reports no_op for a same-doctor request at the exact same instant', async () => {
    const original = await createConfirmedPaidHold(
      new Date('2031-03-07T09:00:00.000Z'),
      new Date('2031-03-07T09:20:00.000Z'),
    );

    const result = await rescheduleBookingHold({
      currentHoldId: original.id,
      startAt: original.startAt,
      endAt: original.endAt,
      // Staff actor: these cover payment carry-over, and fixtures sit outside the patient booking window.
      actor: `staff:integration-test`,
    });

    expect(result).toMatchObject({ ok: false, reason: 'no_op' });

    const unchanged = await prisma.bookingHold.findUniqueOrThrow({ where: { id: original.id } });
    expect(unchanged.status).toBe('confirmed');
  });
});
