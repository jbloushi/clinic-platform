import { prisma } from '@/lib/db';

export type ReleaseResult = { ok: true } | { ok: false; reason: 'not_found' | 'hold_not_active' };

/**
 * Take a patient off a time that is being held for them, so someone else can
 * carry on with it (the "Not you?" link on a shared phone). Only the patient it
 * is attached to can do this, and only before payment has started: once a
 * checkout exists the booking belongs to whoever began it.
 *
 * Whatever note they typed for the clinic, and who the visit was for, go with them.
 */
export async function releaseHoldIdentity(holdId: string, patientId: string): Promise<ReleaseResult> {
  const released = await prisma.bookingHold.updateMany({
    where: { id: holdId, patientIdentityId: patientId, status: 'held' },
    data: { patientIdentityId: null, dependentId: null, reason: null },
  });
  if (released.count === 1) return { ok: true };

  const hold = await prisma.bookingHold.findUnique({ where: { id: holdId }, select: { patientIdentityId: true } });
  // Same answer whether the hold is missing or someone else's.
  return hold && hold.patientIdentityId === patientId ? { ok: false, reason: 'hold_not_active' } : { ok: false, reason: 'not_found' };
}
