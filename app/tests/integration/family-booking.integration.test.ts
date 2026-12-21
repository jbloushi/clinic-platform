import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/db';
import { mockProvider } from '@/lib/data/mock/provider';
import { finalizeBooking } from '@/lib/data/finalization';
import { releaseHoldIdentity } from '@/lib/booking/hold-identity';

/**
 * A visit booked for a family member must land in that person's medical record,
 * not the parent's. The account holder's own bookings must be unaffected.
 */

let ownerId: string;
let dependentId: string;
const holdIds: string[] = [];
const created: string[] = [];
const realCreateAppointment = mockProvider.createAppointment;

async function paidHold(dependent: string | null, day: number) {
  const hold = await prisma.bookingHold.create({
    data: {
      patientIdentityId: ownerId,
      dependentId: dependent,
      practitionerOpenemrId: 'mock-practitioner-1',
      serviceId: 'test-family-booking-service',
      startAt: new Date(`2033-06-0${day}T09:00:00.000Z`),
      endAt: new Date(`2033-06-0${day}T09:20:00.000Z`),
      status: 'pending_payment',
      holdExpiresAt: new Date('2033-06-01T08:00:00.000Z'),
      servicePriceSnapshot: 1000,
    },
  });
  holdIds.push(hold.id);
  await prisma.payment.create({
    data: { bookingHoldId: hold.id, patientId: ownerId, amountMinor: 1000, currency: 'KWD', method: 'card_mock', status: 'succeeded' },
  });
  return hold;
}

beforeAll(async () => {
  ownerId = (await prisma.patientIdentity.create({ data: { mobile: `test-family-${Date.now()}`, firstName: 'Mona', lastName: 'Parent' } })).id;
  dependentId = (await prisma.patientDependent.create({ data: { ownerId, firstName: 'Yousef', lastName: 'Parent' } })).id;
  mockProvider.createAppointment = async (data, ...rest) => {
    created.push(data.patientId);
    return realCreateAppointment(data, ...rest);
  };
});

afterAll(async () => {
  mockProvider.createAppointment = realCreateAppointment;
  await prisma.bookingChange.deleteMany({ where: { bookingId: { in: holdIds } } });
  await prisma.payment.deleteMany({ where: { bookingHoldId: { in: holdIds } } });
  await prisma.bookingHold.deleteMany({ where: { id: { in: holdIds } } });
  await prisma.patientDependent.deleteMany({ where: { ownerId } });
  await prisma.patientIdentity.delete({ where: { id: ownerId } });
});

describe('booking for a family member', () => {
  it("registers the family member's own record and books the visit under it", async () => {
    const hold = await paidHold(dependentId, 1);
    expect(await finalizeBooking(hold.id)).toMatchObject({ ok: true });

    const dependent = await prisma.patientDependent.findUniqueOrThrow({ where: { id: dependentId } });
    const owner = await prisma.patientIdentity.findUniqueOrThrow({ where: { id: ownerId } });
    expect(dependent.openemrPatientUuid).toBeTruthy();
    expect(created.at(-1)).toBe(dependent.openemrPatientUuid);
    // Registering the child must not touch the parent's record.
    expect(owner.openemrPatientUuid).toBeNull();
    expect((await mockProvider.getPatientById(dependent.openemrPatientUuid!))?.firstName).toBe('Yousef');
  });

  it('reuses that record for the next visit instead of registering again', async () => {
    const before = (await prisma.patientDependent.findUniqueOrThrow({ where: { id: dependentId } })).openemrPatientUuid;
    const hold = await paidHold(dependentId, 2);
    await finalizeBooking(hold.id);
    expect(created.at(-1)).toBe(before);
  });

  it("books the account holder's own visits under their own record", async () => {
    const hold = await paidHold(null, 3);
    expect(await finalizeBooking(hold.id)).toMatchObject({ ok: true });
    const owner = await prisma.patientIdentity.findUniqueOrThrow({ where: { id: ownerId } });
    expect(owner.openemrPatientUuid).toBeTruthy();
    expect(created.at(-1)).toBe(owner.openemrPatientUuid);
    expect(created.at(-1)).not.toBe((await prisma.patientDependent.findUniqueOrThrow({ where: { id: dependentId } })).openemrPatientUuid);
  });

  it('forgets who the visit was for when the time is handed to someone else', async () => {
    const hold = await prisma.bookingHold.create({
      data: {
        patientIdentityId: ownerId,
        dependentId,
        practitionerOpenemrId: 'mock-practitioner-1',
        serviceId: 'test-family-booking-service',
        startAt: new Date('2033-06-05T09:00:00.000Z'),
        endAt: new Date('2033-06-05T09:20:00.000Z'),
        status: 'held',
        holdExpiresAt: new Date('2033-06-01T08:00:00.000Z'),
      },
    });
    holdIds.push(hold.id);
    expect(await releaseHoldIdentity(hold.id, ownerId)).toEqual({ ok: true });
    expect(await prisma.bookingHold.findUniqueOrThrow({ where: { id: hold.id } })).toMatchObject({ patientIdentityId: null, dependentId: null });
  });
});
