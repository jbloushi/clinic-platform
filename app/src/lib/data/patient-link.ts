import { prisma } from '@/lib/db';
import { getDataProvider } from '@/lib/data';
import { birthDateFromStoredCivilId } from '@/lib/patient/civil-id';

/**
 * Slot-reservation key written to `BookingHold.activeSlotKey`.
 *
 * Normalised through Date so two spellings of the same instant can't both claim
 * a slot — the unique index only catches byte-identical strings.
 */
export function slotKey(practitionerId: string, startIso: string | Date): string {
  return `${practitionerId}|${new Date(startIso).toISOString()}`;
}

/**
 * The same, for a family member someone booked for. They get a record of their
 * own, registered under the account holder's mobile number (the family's
 * contact), so the visit lands in their chart and not the parent's.
 */
export async function ensureEmrDependentId(dependentId: string): Promise<string | null> {
  const dependent = await prisma.patientDependent.findUnique({ where: { id: dependentId } });
  if (!dependent) return null;
  const dp = getDataProvider();
  if (dependent.openemrPatientUuid) {
    const known = await dp.getPatientById(dependent.openemrPatientUuid).catch(() => null);
    if (known) return dependent.openemrPatientUuid;
  }
  const owner = await prisma.patientIdentity.findUnique({ where: { id: dependent.ownerId }, select: { mobile: true } });
  if (!owner) return null;
  const created = await dp.createPatient({
    firstName: dependent.firstName,
    lastName: dependent.lastName,
    mobile: owner.mobile,
    sex: 'unknown',
  });
  await prisma.patientDependent.update({ where: { id: dependent.id }, data: { openemrPatientUuid: created.id } });
  return created.id;
}

/** The EMR patient a booking is for: the family member if there is one, otherwise the account holder. */
export function ensureEmrPatientIdForBooking(hold: { patientIdentityId: string; dependentId: string | null }): Promise<string | null> {
  return hold.dependentId ? ensureEmrDependentId(hold.dependentId) : ensureEmrPatientId(hold.patientIdentityId);
}

/**
 * Resolve a platform identity to a live EMR patient id, registering one if
 * needed.
 *
 * The mapping on PatientIdentity is a cache of an id the EMR owns, so it can go
 * stale in ways we don't control: a record merged into another, purged for a
 * data request, or — in mock mode — lost when the dev server restarts. Trusting
 * it blindly turns any of those into a permanent booking failure for that
 * patient, with no path back short of a manual DB edit.
 *
 * So the stored id is verified before use, and re-registered when it no longer
 * resolves. Callers get an id that was valid a moment ago rather than one that
 * merely used to be.
 */
export async function ensureEmrPatientId(
  identityId: string,
  fallbackName?: { firstName?: string; lastName?: string },
): Promise<string | null> {
  const identity = await prisma.patientIdentity.findUnique({ where: { id: identityId } });
  if (!identity) return null;

  const dp = getDataProvider();

  if (identity.openemrPatientUuid) {
    const known = await dp.getPatientById(identity.openemrPatientUuid).catch(() => null);
    if (known) return identity.openemrPatientUuid;
  }

  const firstName = fallbackName?.firstName ?? identity.firstName;
  const lastName = fallbackName?.lastName ?? identity.lastName;
  // Without a name there's nothing to register under; the caller should collect
  // one rather than have us invent a placeholder record in the EMR.
  if (!firstName || !lastName) return null;

  // A Civil ID carries the date of birth, so the EMR record doesn't need the 1970 placeholder.
  const dateOfBirth = identity.civilIdEnc ? await birthDateFromStoredCivilId(identity.id) : undefined;
  const created = await dp.createPatient({
    firstName,
    lastName,
    mobile: identity.mobile,
    dateOfBirth,
    sex: 'unknown',
  });

  await prisma.patientIdentity.update({
    where: { id: identity.id },
    data: { openemrPatientUuid: created.id, firstName, lastName },
  });

  return created.id;
}
