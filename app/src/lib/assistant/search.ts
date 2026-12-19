import { addDays, clinicMinutesOfDay, type DayKey } from '@/lib/clinic-time';
import { getDataProvider } from '@/lib/data';
import { getEffectiveOfferingConfiguration, listPractitionerOfferings } from '@/lib/data/offering-repo';
import type { Practitioner } from '@/lib/data/types';
import type { TimeOfDay } from './parser';

/**
 * Turn "what the patient asked for" into real, bookable slots using the same
 * offerings, availability rules, booking window and conflicts as the website
 * (getAvailableSlots applies them all). The assistant only ever offers what
 * this returns, and re-checks it when the hold is created.
 */

export type SlotOption = {
  start: string;
  end: string;
  doctorUuid: string;
  doctor: Practitioner;
  /** Show the doctor's name to the patient (the offering allows choosing a doctor). */
  nameVisible: boolean;
  offeringId: string;
  departmentId: string;
  serviceId: string;
  serviceName: string;
  serviceNameAr: string | null;
  durationMinutes: number;
  priceMinor: number;
  allowPatientChoice: boolean;
};

export type SearchArgs = {
  branchId: string;
  departmentId?: string;
  serviceId?: string;
  doctorUuid?: string;
  from: DayKey;
  to: DayKey;
  timeOfDay?: TimeOfDay;
  /** "HH:MM" — closest slots first. */
  time?: string;
};

const BANDS: Record<TimeOfDay, [number, number]> = {
  morning: [0, 12 * 60],
  noon: [12 * 60, 14 * 60],
  afternoon: [14 * 60, 17 * 60],
  evening: [17 * 60, 24 * 60],
};

const toMinutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

/** Pick one service for a department: the consultation, else the first by sort order. */
export function pickService<T extends { service: { id: string; name: string; slug: string; sortOrder: number } }>(offerings: T[]): string | undefined {
  const byService = new Map<string, T['service']>();
  for (const o of offerings) byService.set(o.service.id, o.service);
  const services = [...byService.values()].sort((a, b) => {
    const ac = /consult/i.test(a.slug) ? 0 : 1;
    const bc = /consult/i.test(b.slug) ? 0 : 1;
    return ac - bc || a.sortOrder - b.sortOrder || a.name.localeCompare(b.name);
  });
  return services[0]?.id;
}

export async function findSlotOptions(args: SearchArgs): Promise<{ options: SlotOption[]; serviceId?: string }> {
  const all = await listPractitionerOfferings({
    branchId: args.branchId,
    departmentId: args.departmentId,
    serviceId: args.serviceId,
    specialistOpenemrUuid: args.doctorUuid,
    activeOnly: true,
    publishedOnly: true,
  });
  let offerings = all.filter((o) => o.allowAutoAssignment || o.allowPatientChoice);
  if (args.doctorUuid) offerings = offerings.filter((o) => o.allowPatientChoice);
  const serviceId = args.serviceId ?? pickService(offerings);
  if (!serviceId) return { options: [] };
  offerings = offerings.filter((o) => o.serviceId === serviceId);

  const dp = getDataProvider();
  const options: SlotOption[] = [];
  await Promise.all(
    offerings.map(async (offering) => {
      const [doctor, config] = await Promise.all([dp.getPractitionerById(offering.specialistOpenemrUuid).catch(() => null), getEffectiveOfferingConfiguration(offering.id)]);
      if (!doctor || !doctor.active || !config) return;
      const slots = await dp.getAvailableSlots(offering.specialistOpenemrUuid, args.from, args.to, config.durationMinutes, { branchId: args.branchId, serviceId });
      for (const slot of slots) {
        if (!slot.available || new Date(slot.start).getTime() <= Date.now()) continue;
        options.push({
          start: slot.start,
          end: slot.end,
          doctorUuid: offering.specialistOpenemrUuid,
          doctor,
          nameVisible: offering.allowPatientChoice,
          offeringId: offering.id,
          departmentId: offering.departmentId,
          serviceId,
          serviceName: offering.service.name,
          serviceNameAr: offering.service.nameAr,
          durationMinutes: config.durationMinutes,
          priceMinor: config.priceMinor,
          allowPatientChoice: offering.allowPatientChoice,
        });
      }
    }),
  );

  let filtered = options;
  if (args.timeOfDay) {
    const [lo, hi] = BANDS[args.timeOfDay];
    filtered = filtered.filter((o) => {
      const m = clinicMinutesOfDay(o.start);
      return m >= lo && m < hi;
    });
  }
  if (args.time) {
    const want = toMinutes(args.time);
    // An exact time, or the closest ones within 90 minutes of it.
    filtered = filtered.filter((o) => Math.abs(clinicMinutesOfDay(o.start) - want) <= 90);
    filtered.sort((a, b) => Math.abs(clinicMinutesOfDay(a.start) - want) - Math.abs(clinicMinutesOfDay(b.start) - want) || a.start.localeCompare(b.start));
    return { options: dedupeByStart(filtered, true), serviceId };
  }
  filtered.sort((a, b) => a.start.localeCompare(b.start) || a.doctor.lastName.localeCompare(b.doctor.lastName));
  return { options: dedupeByStart(filtered, false), serviceId };
}

/**
 * One option per start time when the doctor isn't named in the offer (the
 * hold engine will assign), one per doctor+time when names are shown.
 */
function dedupeByStart(options: SlotOption[], keepOrder: boolean): SlotOption[] {
  const seen = new Set<string>();
  const out: SlotOption[] = [];
  for (const o of options) {
    const key = o.nameVisible ? `${o.doctorUuid}|${o.start}` : o.start;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(o);
  }
  return keepOrder ? out : out;
}

/** Page of results with at most `perDay` per calendar day, so a week-long window shows variety. */
export function pageOptions(options: SlotOption[], page: number, size = 5, perDay = 3): { items: SlotOption[]; more: boolean } {
  const counts = new Map<string, number>();
  const spread: SlotOption[] = [];
  const rest: SlotOption[] = [];
  for (const o of options) {
    const day = o.start.slice(0, 10);
    const c = counts.get(day) ?? 0;
    if (c < perDay) {
      counts.set(day, c + 1);
      spread.push(o);
    } else rest.push(o);
  }
  const ordered = [...spread, ...rest];
  const items = ordered.slice(page * size, page * size + size);
  return { items, more: ordered.length > page * size + size };
}

export const DEFAULT_WINDOW_DAYS = 7;
export const WIDE_WINDOW_DAYS = 21;
export { addDays };
