import { prisma } from '@/lib/db';
import { normalizeMobile } from '@/lib/auth/mobile';

/**
 * A doctor's WhatsApp number, used only to alert them to booking requests.
 * Kept out of the shared Practitioner object on purpose: that object is passed to
 * public pages, and a staff phone number must never reach a patient's browser.
 */
export async function getPractitionerMobile(practitionerId: string): Promise<string | null> {
  const row = await prisma.emrPractitioner.findUnique({ where: { id: practitionerId }, select: { mobile: true } }).catch(() => null);
  return row?.mobile ?? null;
}

/** Save (international form) or clear (blank) the number. */
export async function setPractitionerMobile(practitionerId: string, raw: string): Promise<void> {
  const mobile = raw.trim() ? normalizeMobile(raw) : '';
  await prisma.emrPractitioner.update({ where: { id: practitionerId }, data: { mobile: mobile || null } });
}
