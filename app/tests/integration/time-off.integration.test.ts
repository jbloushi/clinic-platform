import { afterAll, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/db';
import { addTimeOff, getTimeOffRanges, listTimeOff, removeTimeOff } from '@/lib/data/time-off';
import { generateSlotsFromBooked } from '@/lib/data/slots';
import type { AvailabilityRule } from '@/lib/data/types';

/** Days a doctor is away stop being offered, and nothing else is touched. */

const specialistId = `test-time-off-${Date.now()}`;
const rules = [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({ dayOfWeek, startTime: '09:00', endTime: '11:00', slotMinutes: 30 })) as unknown as AvailabilityRule[];
const open = (slots: { available: boolean }[]) => slots.filter((s) => s.available).length;

afterAll(async () => {
  await prisma.timeOff.deleteMany({ where: { specialistId } });
});

describe('time off', () => {
  it('removes the slots on the days away and leaves the rest', async () => {
    const before = generateSlotsFromBooked(specialistId, rules, '2031-06-09', '2031-06-13', [], 30);
    expect(open(before)).toBe(20); // five days of four half-hour slots

    const entry = await addTimeOff({ specialistId, startDate: '2031-06-10', endDate: '2031-06-11', reason: 'Leave', createdBy: 'staff:test' });
    const ranges = await getTimeOffRanges(specialistId, '2031-06-09', '2031-06-13');
    expect(ranges).toHaveLength(1);

    const during = generateSlotsFromBooked(specialistId, rules, '2031-06-09', '2031-06-13', ranges, 30);
    expect(open(during)).toBe(12); // two of the five days are gone
    const dayOf = (iso: string) => new Date(new Date(iso).getTime() + 3 * 3_600_000).toISOString().slice(0, 10); // Kuwait is UTC+3
    expect(during.filter((s) => s.available).map((s) => dayOf(s.start))).not.toContain('2031-06-10');
    expect(during.filter((s) => s.available).map((s) => dayOf(s.start))).not.toContain('2031-06-11');

    expect((await listTimeOff(specialistId, '2031-06-01'))[0]).toMatchObject({ startDate: '2031-06-10', endDate: '2031-06-11', reason: 'Leave' });
    expect(await removeTimeOff(specialistId, entry.id)).toBe(true);
    expect(await getTimeOffRanges(specialistId, '2031-06-09', '2031-06-13')).toHaveLength(0);
  });

  it('only counts time off that overlaps the dates asked for, and only for that doctor', async () => {
    await addTimeOff({ specialistId, startDate: '2031-07-01', endDate: '2031-07-03', createdBy: 'staff:test' });
    expect(await getTimeOffRanges(specialistId, '2031-06-20', '2031-06-30')).toHaveLength(0);
    expect(await getTimeOffRanges(specialistId, '2031-07-03', '2031-07-09')).toHaveLength(1);
    expect(await getTimeOffRanges('someone-else', '2031-07-01', '2031-07-03')).toHaveLength(0);
  });

  it("will not remove another doctor's entry", async () => {
    const entry = await addTimeOff({ specialistId, startDate: '2031-08-01', endDate: '2031-08-01', createdBy: 'staff:test' });
    expect(await removeTimeOff('someone-else', entry.id)).toBe(false);
    expect(await removeTimeOff(specialistId, entry.id)).toBe(true);
  });
});
