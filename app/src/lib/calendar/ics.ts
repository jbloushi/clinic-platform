import ICAL from 'ical.js';
import { addDays, clinicDateTimeToUtc } from '@/lib/clinic-time';
import { isClinicUid, type BusyBlock, type CalendarEventInput } from './types';

/**
 * iCalendar (RFC 5545) in and out, for CalDAV calendars (iCloud and others).
 *
 * Writing: one plain VEVENT per booking, in UTC, with only the appointment's
 * time, service, branch and reference — never a patient's name or any clinical
 * detail (calendars sync to phones and third-party services).
 *
 * Reading: only *times* are extracted — never titles, attendees or notes — and
 * the clinic's own entries are skipped so a booking doesn't block itself.
 */

const CRLF = '\r\n';

function escapeText(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

/** Fold long lines at 75 octets, as the spec requires. */
function fold(line: string): string {
  const bytes = Buffer.from(line, 'utf8');
  if (bytes.length <= 75) return line;
  const parts: string[] = [];
  let start = 0;
  let limit = 75;
  while (start < bytes.length) {
    let end = Math.min(start + limit, bytes.length);
    // Never cut inside a multi-byte character.
    while (end < bytes.length && (bytes[end] & 0xc0) === 0x80) end -= 1;
    parts.push(bytes.subarray(start, end).toString('utf8'));
    start = end;
    limit = 74; // continuation lines start with a space
  }
  return parts.join(`${CRLF} `);
}

const utc = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

export function buildIcs(event: CalendarEventInput, opts: { sequence?: number } = {}): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Dr. Al Jarallah Clinic//Calendar sync//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${event.uid}`,
    `DTSTAMP:${utc(new Date())}`,
    `DTSTART:${utc(event.start)}`,
    `DTEND:${utc(event.end)}`,
    `SUMMARY:${escapeText(event.summary)}`,
    `DESCRIPTION:${escapeText(event.description)}`,
    ...(event.location ? [`LOCATION:${escapeText(event.location)}`] : []),
    'STATUS:CONFIRMED',
    'TRANSP:OPAQUE',
    `SEQUENCE:${opts.sequence ?? 0}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return lines.map(fold).join(CRLF) + CRLF;
}

/** A date or date-time from the file as a real instant; floating times are the clinic's own. */
function toInstant(time: ICAL.Time): Date {
  if (time.isDate) return clinicDateTimeToUtc(time.toString().slice(0, 10), '00:00');
  const zone = time.zone;
  const floating = !zone || zone === ICAL.Timezone.localTimezone || zone.tzid === 'floating';
  if (floating) {
    const p = (n: number) => String(n).padStart(2, '0');
    return clinicDateTimeToUtc(`${time.year}-${p(time.month)}-${p(time.day)}`, `${p(time.hour)}:${p(time.minute)}`);
  }
  return time.toJSDate();
}

/**
 * Busy blocks from one calendar object (an .ics file, possibly with repeating
 * events and edited occurrences) that fall inside [from, to).
 */
export function busyFromIcs(data: string, from: Date, to: Date): BusyBlock[] {
  let root: ICAL.Component;
  try {
    root = new ICAL.Component(ICAL.parse(data));
  } catch {
    return [];
  }
  // Make named time zones in the file (VTIMEZONE) known so TZID times convert correctly.
  for (const tz of root.getAllSubcomponents('vtimezone')) {
    try {
      ICAL.TimezoneService.register(tz);
    } catch {
      /* an unusable zone falls back to floating (clinic time) below */
    }
  }

  const events = root.getAllSubcomponents('vevent').map((v) => new ICAL.Event(v));
  const masters = new Map<string, ICAL.Event>();
  const standalone: ICAL.Event[] = [];
  for (const ev of events) {
    if (ev.isRecurrenceException()) continue;
    masters.set(ev.uid, ev);
  }
  for (const ev of events) {
    if (ev.isRecurrenceException()) masters.get(ev.uid)?.relateException(ev);
  }
  standalone.push(...masters.values());

  const blocks: BusyBlock[] = [];
  const push = (start: ICAL.Time, end: ICAL.Time) => {
    const s = toInstant(start);
    const e = toInstant(end);
    if (e > from && s < to && e > s) blocks.push({ start: s, end: e });
  };

  for (const ev of standalone) {
    const component = ev.component;
    if (isClinicUid(ev.uid)) continue;
    if (String(component.getFirstPropertyValue('status') ?? '').toUpperCase() === 'CANCELLED') continue;
    if (String(component.getFirstPropertyValue('transp') ?? '').toUpperCase() === 'TRANSPARENT') continue;

    if (!ev.isRecurring()) {
      push(ev.startDate, ev.endDate);
      continue;
    }
    // Repeating event: walk its occurrences through the window (edited ones come back adjusted).
    const iterator = ev.iterator();
    const limit = ICAL.Time.fromJSDate(to, true);
    let next: ICAL.Time | null;
    let guard = 0;
    while ((next = iterator.next()) && next.compare(limit) < 0 && guard++ < 1000) {
      const detail = ev.getOccurrenceDetails(next);
      if (String(detail.item.component.getFirstPropertyValue('status') ?? '').toUpperCase() === 'CANCELLED') continue;
      push(detail.startDate, detail.endDate);
    }
  }
  return blocks;
}

/** Merge overlapping or touching blocks. */
export function mergeBlocks(blocks: BusyBlock[]): BusyBlock[] {
  const sorted = [...blocks].sort((a, b) => a.start.getTime() - b.start.getTime());
  const out: BusyBlock[] = [];
  for (const b of sorted) {
    const last = out[out.length - 1];
    if (last && b.start <= last.end) last.end = new Date(Math.max(last.end.getTime(), b.end.getTime()));
    else out.push({ start: b.start, end: b.end });
  }
  return out;
}

export { addDays };
