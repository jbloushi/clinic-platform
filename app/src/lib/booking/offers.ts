import type { BookingHold } from '@prisma/client';
import { prisma } from '@/lib/db';
import { env } from '@/lib/env';
import { addDays, clinicTodayKey } from '@/lib/clinic-time';
import { findSlotOptions, type SlotOption } from '@/lib/assistant/search';
import type { Language } from '@/lib/messaging/catalog';

/**
 * When the clinic can't give a patient the time they asked for (declined, unanswered,
 * or cancelled by the clinic), offer somewhere to go next: the nearest times with the
 * same doctor, and the earliest time with a couple of other doctors for the same service.
 */

export const SAME_DOCTOR_OFFERS = 3;
export const OTHER_DOCTOR_OFFERS = 2;
const WINDOW_DAYS = 14;

export type Offer = { start: string; end: string; doctorUuid: string; doctor: SlotOption['doctor']; sameDoctor: boolean; link: string };

/** Pure choice of which options to show: kept separate so it can be tested without a database. */
export function chooseOffers(options: SlotOption[], hold: { practitionerId: string; startAt: Date }, now = new Date()): SlotOption[] {
  const usable = options
    // Only doctors the patient may choose can be booked by name from a link.
    .filter((o) => o.allowPatientChoice)
    .filter((o) => new Date(o.start).getTime() > now.getTime())
    .filter((o) => !(o.doctorUuid === hold.practitionerId && new Date(o.start).getTime() === hold.startAt.getTime()))
    .sort((a, b) => a.start.localeCompare(b.start));

  const same = usable.filter((o) => o.doctorUuid === hold.practitionerId).slice(0, SAME_DOCTOR_OFFERS);
  const seen = new Set<string>();
  const others: SlotOption[] = [];
  for (const o of usable) {
    if (o.doctorUuid === hold.practitionerId || seen.has(o.doctorUuid)) continue;
    seen.add(o.doctorUuid);
    others.push(o);
    if (others.length >= OTHER_DOCTOR_OFFERS) break;
  }
  return [...same, ...others];
}

export async function buildOffers(hold: Pick<BookingHold, 'branchId' | 'serviceId' | 'practitionerId' | 'startAt'>): Promise<Offer[]> {
  if (!hold.branchId) return [];
  const branch = await prisma.branch.findUnique({ where: { id: hold.branchId }, select: { slug: true } });
  if (!branch) return [];
  const today = clinicTodayKey();
  const { options } = await findSlotOptions({ branchId: hold.branchId, serviceId: hold.serviceId, from: today, to: addDays(today, WINDOW_DAYS) }).catch(() => ({ options: [] as SlotOption[] }));
  const base = env.APP_PUBLIC_URL.replace(/\/$/, '');
  return chooseOffers(options, hold).map((o) => ({
    start: o.start,
    end: o.end,
    doctorUuid: o.doctorUuid,
    doctor: o.doctor,
    sameDoctor: o.doctorUuid === hold.practitionerId,
    link: `${base}/book?practitionerId=${encodeURIComponent(o.doctorUuid)}&serviceId=${encodeURIComponent(o.serviceId)}&branch=${encodeURIComponent(branch.slug)}&start=${encodeURIComponent(o.start)}&end=${encodeURIComponent(o.end)}`,
  }));
}

/** The offers as lines for a message: "• Sun 20 Dec · 11:00 AM with Dr. X\n  link". Empty when there are none. */
export function formatOffers(offers: Offer[], lang: Language, when: (instant: Date, lang: Language) => string): string {
  return offers
    .map((o) => {
      const name = lang === 'ar' ? `د. ${o.doctor.firstName} ${o.doctor.lastName}` : `${o.doctor.title} ${o.doctor.firstName} ${o.doctor.lastName}`.trim();
      return `• ${when(new Date(o.start), lang)} — ${name}\n  ${o.link}`;
    })
    .join('\n');
}
