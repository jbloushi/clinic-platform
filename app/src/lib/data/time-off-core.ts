import { z } from 'zod';

function isRealDay(v: string): boolean {
  const d = new Date(`${v}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(isRealDay, 'Not a real date');

export const MAX_TIME_OFF_DAYS = 365;

/** First and last day away, inclusive. The last day may not be before the first, and a stretch is capped at a year. */
export const timeOffSchema = z
  .object({ startDate: day, endDate: day, reason: z.string().trim().max(200).optional() })
  .refine((v) => v.endDate >= v.startDate, { message: 'The last day cannot be before the first day', path: ['endDate'] })
  .refine(
    (v) => (Date.parse(`${v.endDate}T00:00:00Z`) - Date.parse(`${v.startDate}T00:00:00Z`)) / 86_400_000 < MAX_TIME_OFF_DAYS,
    { message: 'Time off can cover at most a year at a time', path: ['endDate'] },
  );
