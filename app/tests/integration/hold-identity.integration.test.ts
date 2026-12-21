import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/db';
import { releaseHoldIdentity } from '@/lib/booking/hold-identity';

/** "Not you?" on the details step: only the owner can unlink, and only before payment starts. */

let ownerId: string;
let otherId: string;
const holdIds: string[] = [];

async function makeHold(status: string, patientIdentityId: string | null = ownerId, reason: string | null = 'private note') {
  const n = holdIds.length;
  const hold = await prisma.bookingHold.create({
    data: {
      patientIdentityId,
      practitionerOpenemrId: 'mock-practitioner-1',
      serviceId: 'test-hold-identity-service',
      startAt: new Date(`2032-05-0${n + 1}T09:00:00.000Z`),
      endAt: new Date(`2032-05-0${n + 1}T09:20:00.000Z`),
      status,
      holdExpiresAt: new Date('2032-05-01T08:00:00.000Z'),
      reason,
    },
  });
  holdIds.push(hold.id);
  return hold;
}

beforeAll(async () => {
  const stamp = Date.now();
  ownerId = (await prisma.patientIdentity.create({ data: { mobile: `test-hid-a-${stamp}`, firstName: 'Owner', lastName: 'Test' } })).id;
  otherId = (await prisma.patientIdentity.create({ data: { mobile: `test-hid-b-${stamp}`, firstName: 'Other', lastName: 'Test' } })).id;
});

afterAll(async () => {
  await prisma.bookingHold.deleteMany({ where: { id: { in: holdIds } } });
  await prisma.patientIdentity.deleteMany({ where: { id: { in: [ownerId, otherId] } } });
});

describe('releaseHoldIdentity', () => {
  it('unlinks the owner from a held time and clears their note', async () => {
    const hold = await makeHold('held');
    expect(await releaseHoldIdentity(hold.id, ownerId)).toEqual({ ok: true });
    const after = await prisma.bookingHold.findUniqueOrThrow({ where: { id: hold.id } });
    expect(after).toMatchObject({ patientIdentityId: null, reason: null, status: 'held' });
  });

  it('refuses anyone but the owner, and says nothing about whose it is', async () => {
    const hold = await makeHold('held');
    expect(await releaseHoldIdentity(hold.id, otherId)).toEqual({ ok: false, reason: 'not_found' });
    expect(await releaseHoldIdentity('no-such-hold', ownerId)).toEqual({ ok: false, reason: 'not_found' });
    expect((await prisma.bookingHold.findUniqueOrThrow({ where: { id: hold.id } })).patientIdentityId).toBe(ownerId);
  });

  it('refuses once payment has started', async () => {
    const hold = await makeHold('pending_payment');
    expect(await releaseHoldIdentity(hold.id, ownerId)).toEqual({ ok: false, reason: 'hold_not_active' });
    expect((await prisma.bookingHold.findUniqueOrThrow({ where: { id: hold.id } })).patientIdentityId).toBe(ownerId);
  });

  it('does nothing for a hold nobody is attached to', async () => {
    const hold = await makeHold('held', null, null);
    expect(await releaseHoldIdentity(hold.id, ownerId)).toEqual({ ok: false, reason: 'not_found' });
  });
});
