import { describe, expect, it } from 'vitest';
import {
  addDays,
  clinicDateTimeToUtc,
  clinicDayKey,
  clinicDayRange,
  clinicHour,
  clinicTimeOfDay,
  daysBetween,
  formatClinicTime,
  weekdayOfDayKey,
} from './clinic-time';

describe('clinic-time (Asia/Kuwait)', () => {
  it('turns a 09:00 Kuwait rule into 06:00Z regardless of the server zone', () => {
    expect(clinicDateTimeToUtc('2026-12-20', '09:00').toISOString()).toBe('2026-12-20T06:00:00.000Z');
  });

  it('round-trips an instant back to the clinic day and time', () => {
    const instant = new Date('2026-12-20T21:30:00.000Z'); // 00:30 next day in Kuwait
    expect(clinicDayKey(instant)).toBe('2026-12-21');
    expect(clinicTimeOfDay(instant)).toBe('00:30');
    expect(clinicHour(instant)).toBe(0);
  });

  it('formats in clinic time, not the viewer zone', () => {
    expect(formatClinicTime('2026-12-20T06:00:00.000Z')).toBe('9:00 AM');
  });

  it('does calendar arithmetic on day keys', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(weekdayOfDayKey('2026-12-20')).toBe(0); // Sunday
    expect(daysBetween('2026-12-19', '2026-12-25')).toBe(6);
  });

  it('builds a half-open UTC range covering whole clinic days', () => {
    const r = clinicDayRange('2026-12-20', '2026-12-21');
    expect(r.start.toISOString()).toBe('2026-12-19T21:00:00.000Z');
    expect(r.end.toISOString()).toBe('2026-12-21T21:00:00.000Z');
  });
});
