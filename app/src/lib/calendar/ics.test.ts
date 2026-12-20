import { describe, expect, it } from 'vitest';
import { buildIcs, busyFromIcs, mergeBlocks } from './ics';
import { clinicUid } from './types';

const from = new Date('2026-12-20T00:00:00Z');
const to = new Date('2027-01-20T00:00:00Z');
const wrap = (...vevents: string[]) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//t//EN', ...vevents, 'END:VCALENDAR'].join('\r\n');
const iso = (b: { start: Date; end: Date }[]) => b.map((x) => `${x.start.toISOString()}→${x.end.toISOString()}`);

describe('buildIcs', () => {
  const ics = buildIcs({ uid: clinicUid('abc'), bookingId: 'abc', summary: 'Clinic appointment · Gastro, consult', description: 'Booking AJ-ABC1\nDetails are in the clinic system.', location: 'Hawally branch', start: new Date('2026-12-22T07:00:00Z'), end: new Date('2026-12-22T07:30:00Z') });
  it('writes a valid, escaped, UTC event with no patient data', () => {
    expect(ics).toContain('UID:booking-abc@draljarallah.clinic');
    expect(ics).toContain('DTSTART:20261222T070000Z');
    expect(ics).toContain('SUMMARY:Clinic appointment · Gastro\\, consult');
    expect(ics).toContain('DESCRIPTION:Booking AJ-ABC1\\nDetails are in the clinic system.');
    expect(ics.split('\r\n').every((l) => Buffer.byteLength(l) <= 75)).toBe(true);
  });
  it('round-trips through the reader (and is skipped as the clinic’s own entry)', () => {
    expect(busyFromIcs(ics, from, to)).toEqual([]);
  });
});

describe('busyFromIcs', () => {
  it('reads UTC times and ignores transparent / cancelled events', () => {
    const data = wrap(
      'BEGIN:VEVENT\r\nUID:a\r\nDTSTART:20261222T060000Z\r\nDTEND:20261222T070000Z\r\nSUMMARY:Gym\r\nEND:VEVENT',
      'BEGIN:VEVENT\r\nUID:b\r\nDTSTART:20261222T080000Z\r\nDTEND:20261222T090000Z\r\nTRANSP:TRANSPARENT\r\nEND:VEVENT',
      'BEGIN:VEVENT\r\nUID:c\r\nDTSTART:20261222T100000Z\r\nDTEND:20261222T110000Z\r\nSTATUS:CANCELLED\r\nEND:VEVENT',
    );
    // The reader sees one object per file in practice; here all three are in one for brevity.
    expect(iso(busyFromIcs(data, from, to))).toEqual(['2026-12-22T06:00:00.000Z→2026-12-22T07:00:00.000Z']);
  });

  it('converts a named time zone using the file’s VTIMEZONE', () => {
    const data = wrap(
      'BEGIN:VTIMEZONE\r\nTZID:Asia/Kuwait\r\nBEGIN:STANDARD\r\nDTSTART:19700101T000000\r\nTZOFFSETFROM:+0300\r\nTZOFFSETTO:+0300\r\nTZNAME:AST\r\nEND:STANDARD\r\nEND:VTIMEZONE',
      'BEGIN:VEVENT\r\nUID:z\r\nDTSTART;TZID=Asia/Kuwait:20261222T100000\r\nDTEND;TZID=Asia/Kuwait:20261222T110000\r\nEND:VEVENT',
    );
    expect(iso(busyFromIcs(data, from, to))).toEqual(['2026-12-22T07:00:00.000Z→2026-12-22T08:00:00.000Z']);
  });

  it('treats floating times as clinic (Kuwait) time', () => {
    const data = wrap('BEGIN:VEVENT\r\nUID:f\r\nDTSTART:20261222T100000\r\nDTEND:20261222T110000\r\nEND:VEVENT');
    expect(iso(busyFromIcs(data, from, to))).toEqual(['2026-12-22T07:00:00.000Z→2026-12-22T08:00:00.000Z']);
  });

  it('treats an all-day event as the whole clinic day', () => {
    const data = wrap('BEGIN:VEVENT\r\nUID:d\r\nDTSTART;VALUE=DATE:20261224\r\nDTEND;VALUE=DATE:20261225\r\nEND:VEVENT');
    expect(iso(busyFromIcs(data, from, to))).toEqual(['2026-12-23T21:00:00.000Z→2026-12-24T21:00:00.000Z']);
  });

  it('expands a weekly repeat inside the window and honours an edited occurrence', () => {
    const data = wrap(
      'BEGIN:VEVENT\r\nUID:r\r\nDTSTART:20261221T060000Z\r\nDTEND:20261221T070000Z\r\nRRULE:FREQ=WEEKLY;COUNT=3\r\nEND:VEVENT',
      // The second occurrence (28th) was moved two hours later.
      'BEGIN:VEVENT\r\nUID:r\r\nRECURRENCE-ID:20261228T060000Z\r\nDTSTART:20261228T080000Z\r\nDTEND:20261228T090000Z\r\nEND:VEVENT',
    );
    expect(iso(busyFromIcs(data, from, to))).toEqual([
      '2026-12-21T06:00:00.000Z→2026-12-21T07:00:00.000Z',
      '2026-12-28T08:00:00.000Z→2026-12-28T09:00:00.000Z',
      '2027-01-04T06:00:00.000Z→2027-01-04T07:00:00.000Z',
    ]);
  });

  it('keeps only blocks inside the window and survives garbage', () => {
    const data = wrap('BEGIN:VEVENT\r\nUID:o\r\nDTSTART:20260101T060000Z\r\nDTEND:20260101T070000Z\r\nEND:VEVENT');
    expect(busyFromIcs(data, from, to)).toEqual([]);
    expect(busyFromIcs('not a calendar', from, to)).toEqual([]);
  });
});

describe('mergeBlocks', () => {
  it('joins overlapping and touching blocks', () => {
    const d = (h: number) => new Date(Date.UTC(2026, 11, 22, h));
    expect(mergeBlocks([{ start: d(8), end: d(9) }, { start: d(6), end: d(7) }, { start: d(7), end: d(8, ) }]).length).toBe(1);
  });
});
