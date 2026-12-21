import type { BookingHold } from '@prisma/client';
import { getBranchById } from '@/lib/data/reference-repo';
import type { Locale } from '@/lib/i18n';
import { translate } from '@/lib/i18n/translate';
import { changeOptions, countReschedules, policyForHold, type ChangeOptions } from './policy';

/** Statuses a patient can still move or call off a booking from. */
export const CHANGEABLE_STATUSES: ReadonlySet<string> = new Set(['held', 'pending_payment', 'confirmed']);

/** The change rules for an existing booking, resolved exactly as the API enforces them. */
export async function bookingChangeOptions(
  booking: Pick<BookingHold, 'branchId' | 'serviceId' | 'practitionerOfferingId' | 'startAt' | 'rescheduledFromBookingId'>,
  now = new Date(),
): Promise<ChangeOptions> {
  const [policy, moved] = await Promise.all([policyForHold(booking), countReschedules(booking)]);
  return changeOptions(policy, booking.startAt, moved, now);
}

export type BranchContact = { label: string; href: string };

/** How to reach the branch when a change can't be made online: its phone, else its page. */
export async function branchContact(branchId: string | null, locale: Locale): Promise<BranchContact> {
  const branch = branchId ? await getBranchById(branchId).catch(() => null) : null;
  if (!branch) return { label: translate(locale, 'rules.contactClinic'), href: '/contact' };
  const name = locale === 'ar' ? branch.nameAr : branch.nameEn;
  const phone = branch.phone?.trim();
  if (phone) {
    // Isolate the number so it keeps its order inside Arabic text.
    return { label: translate(locale, 'rules.callBranch', { branch: name, phone: `\u2066${phone}\u2069` }), href: `tel:${phone.replace(/[^\d+]/g, '')}` };
  }
  return { label: translate(locale, 'rules.contactBranch', { branch: name }), href: branch.published ? `/branches/${branch.slug}` : '/contact' };
}
