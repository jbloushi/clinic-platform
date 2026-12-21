import type { AvailabilityRule, ISODate, ISODateTime, Slot } from './types';
import { addDays, clinicDateTimeToUtc, weekdayOfDayKey } from '@/lib/clinic-time';

/**
 * Pure slot generation: availability rules + already-known booked ranges ->
 * a Slot[] for [from, to]. No database call, so callers that fetch booked
 * appointments once for many practitioners can reuse it.
 */
export function generateSlotsFromBooked(
  practitionerId: string,
  availability: AvailabilityRule[],
  from: ISODate,
  to: ISODate,
  booked: { start: number; end: number }[],
  overrideSlotMinutes?: number,
): Slot[] {
  const slots: Slot[] = [];
  // Day keys and rule times are clinic wall-clock (see lib/clinic-time.ts);
  // only the generated instants are UTC.
  for (let day = from; day <= to; day = addDays(day, 1)) {
    const dow = weekdayOfDayKey(day) as AvailabilityRule['dayOfWeek'];
    const rules = availability.filter((r) => r.dayOfWeek === dow);
    for (const r of rules) {
      const slotMin = overrideSlotMinutes ?? r.slotMinutes;
      const dayStart = clinicDateTimeToUtc(day, r.startTime);
      const dayEnd = clinicDateTimeToUtc(day, r.endTime);
      for (
        let t = new Date(dayStart);
        t.getTime() + slotMin * 60_000 <= dayEnd.getTime();
        t = new Date(t.getTime() + slotMin * 60_000)
      ) {
        const slotStart = t.getTime();
        const slotEnd = slotStart + slotMin * 60_000;
        const overlaps = booked.some((b) => b.start < slotEnd && b.end > slotStart);
        // Also drop past slots
        const inPast = slotStart < Date.now();
        slots.push({
          practitionerId,
          start: new Date(slotStart).toISOString() as ISODateTime,
          end: new Date(slotEnd).toISOString() as ISODateTime,
          available: !overlaps && !inPast,
        });
      }
    }
  }
  return slots;
}
