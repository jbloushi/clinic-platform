import { describe, expect, it } from 'vitest';
import { timeOffSchema } from './time-off-core';

describe('timeOffSchema', () => {
  it('accepts a single day and a stretch', () => {
    expect(timeOffSchema.safeParse({ startDate: '2031-04-10', endDate: '2031-04-10' }).success).toBe(true);
    expect(timeOffSchema.safeParse({ startDate: '2031-04-10', endDate: '2031-04-20', reason: '  Leave ' }).success).toBe(true);
  });

  it('refuses an end before the start, impossible dates and an endless absence', () => {
    expect(timeOffSchema.safeParse({ startDate: '2031-04-10', endDate: '2031-04-09' }).success).toBe(false);
    expect(timeOffSchema.safeParse({ startDate: '2031-02-30', endDate: '2031-03-02' }).success).toBe(false);
    expect(timeOffSchema.safeParse({ startDate: '2031-01-01', endDate: '2032-06-01' }).success).toBe(false);
  });
});
