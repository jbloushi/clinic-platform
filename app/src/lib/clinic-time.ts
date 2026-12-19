/**
 * Clinic wall-clock time.
 *
 * Every schedule in this app — availability rules ("Sun 09:00–13:00"), slot
 * labels, reminders, calendar entries — is expressed in the clinic's own time
 * zone, never the server's or the viewer's. A VPS usually runs in UTC and a
 * patient's phone may be anywhere, so relying on `Date#setHours` or a bare
 * `toLocaleTimeString()` shifts every appointment by the zone difference.
 *
 * Conventions used throughout:
 *  - a "day key" is a clinic-local calendar date, `YYYY-MM-DD`;
 *  - instants are plain `Date`s / ISO strings in UTC;
 *  - conversion between the two goes through this module only.
 *
 * Kuwait has no daylight saving, but nothing here assumes a fixed offset, so a
 * branch in another zone only needs a different `NEXT_PUBLIC_CLINIC_TIME_ZONE`.
 */

export const CLINIC_TIME_ZONE = process.env.NEXT_PUBLIC_CLINIC_TIME_ZONE || 'Asia/Kuwait';

export type DayKey = string;

const partsFormatterCache = new Map<string, Intl.DateTimeFormat>();

function partsFormatter(timeZone: string): Intl.DateTimeFormat {
  let f = partsFormatterCache.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      weekday: 'short',
    });
    partsFormatterCache.set(timeZone, f);
  }
  return f;
}

const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/** Wall-clock components of an instant as seen in the clinic's zone. */
export function clinicParts(instant: Date | string | number, timeZone = CLINIC_TIME_ZONE) {
  const date = instant instanceof Date ? instant : new Date(instant);
  const out: Record<string, string> = {};
  for (const part of partsFormatter(timeZone).formatToParts(date)) out[part.type] = part.value;
  return {
    year: Number(out.year),
    month: Number(out.month),
    day: Number(out.day),
    hour: Number(out.hour),
    minute: Number(out.minute),
    second: Number(out.second),
    weekday: WEEKDAYS[out.weekday] ?? 0,
  };
}

/** Offset of `timeZone` from UTC at `instant`, in minutes (Kuwait: +180). */
function offsetMinutes(instant: number, timeZone: string): number {
  const p = clinicParts(instant, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return Math.round((asUtc - Math.floor(instant / 1000) * 1000) / 60_000);
}

/** `"2026-12-20", "09:00"` in the clinic's zone → the UTC instant. */
export function clinicDateTimeToUtc(dayKey: DayKey, time: string, timeZone = CLINIC_TIME_ZONE): Date {
  const [y, m, d] = dayKey.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  const naive = Date.UTC(y, m - 1, d, hh, mm || 0, 0);
  // Two passes settle the offset even across a DST transition.
  let guess = naive - offsetMinutes(naive, timeZone) * 60_000;
  guess = naive - offsetMinutes(guess, timeZone) * 60_000;
  return new Date(guess);
}

/** The clinic-local calendar date of an instant. */
export function clinicDayKey(instant: Date | string | number = new Date()): DayKey {
  const p = clinicParts(instant);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

export function clinicTodayKey(): DayKey {
  return clinicDayKey(new Date());
}

/** Calendar arithmetic on day keys — independent of any time zone. */
export function addDays(dayKey: DayKey, days: number): DayKey {
  const [y, m, d] = dayKey.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return t.toISOString().slice(0, 10);
}

/** 0 = Sunday … 6 = Saturday, for a clinic-local day key. */
export function weekdayOfDayKey(dayKey: DayKey): number {
  const [y, m, d] = dayKey.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** Whole days from `a` to `b` (positive when b is later). */
export function daysBetween(a: DayKey, b: DayKey): number {
  const [ay, am, ad] = a.split('-').map(Number);
  const [by, bm, bd] = b.split('-').map(Number);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86_400_000);
}

/** `[start of fromKey, start of the day after toKey)` as UTC instants. */
export function clinicDayRange(fromKey: DayKey, toKey: DayKey = fromKey): { start: Date; end: Date } {
  return {
    start: clinicDateTimeToUtc(fromKey, '00:00'),
    end: clinicDateTimeToUtc(addDays(toKey, 1), '00:00'),
  };
}

/** Hour of day (0–23) in the clinic's zone — for morning/afternoon grouping. */
export function clinicHour(instant: Date | string | number): number {
  return clinicParts(instant).hour;
}

/** Minutes since clinic-local midnight — for positioning on a day grid. */
export function clinicMinutesOfDay(instant: Date | string | number): number {
  const p = clinicParts(instant);
  return p.hour * 60 + p.minute;
}

/** `HH:MM` (24h) in the clinic's zone. */
export function clinicTimeOfDay(instant: Date | string | number): string {
  const p = clinicParts(instant);
  return `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
}

/**
 * A date to hand to display code for a day key: midday in the clinic, so any
 * formatter that also pins `timeZone: CLINIC_TIME_ZONE` lands on the same date.
 */
export function dayKeyToDate(dayKey: DayKey): Date {
  return clinicDateTimeToUtc(dayKey, '12:00');
}

/** `Intl` formatting pinned to the clinic's zone. */
export function formatInClinic(
  instant: Date | string | number,
  options: Intl.DateTimeFormatOptions,
  locale: string = 'en-US',
): string {
  const date = instant instanceof Date ? instant : new Date(instant);
  return new Intl.DateTimeFormat(locale, { ...options, timeZone: CLINIC_TIME_ZONE }).format(date);
}

/** "11:00 AM" */
export function formatClinicTime(instant: Date | string | number, locale = 'en-US'): string {
  return formatInClinic(instant, { hour: 'numeric', minute: '2-digit' }, locale);
}

/** "Sun, Dec 20" */
export function formatClinicDay(instant: Date | string | number, locale = 'en-US'): string {
  return formatInClinic(instant, { weekday: 'short', month: 'short', day: 'numeric' }, locale);
}

/** "Sun, 20 Dec · 11:00 AM" — the message/confirmation form. */
export function formatClinicWhen(instant: Date | string | number, locale = 'en-GB'): string {
  return `${formatInClinic(instant, { weekday: 'short', day: 'numeric', month: 'short' }, locale)} · ${formatClinicTime(instant, locale === 'en-GB' ? 'en-US' : locale)}`;
}
