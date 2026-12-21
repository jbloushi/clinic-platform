import { describe, expect, it } from 'vitest';
import { formatRelativeDay } from './utils';

const now = new Date('2031-03-10T09:00:00.000Z');
const inDays = (n: number) => new Date(now.getTime() + n * 86_400_000).toISOString();

describe('formatRelativeDay', () => {
  it('uses the Arabic pair form for two days and the singular after ten', () => {
    expect(formatRelativeDay(inDays(2), now, 'ar')).toBe('بعد يومين');
    expect(formatRelativeDay(inDays(3), now, 'ar')).toBe('بعد ٣ أيام');
    expect(formatRelativeDay(inDays(12), now, 'ar')).toBe('بعد ١٢ يومًا');
    expect(formatRelativeDay(inDays(-2), now, 'ar')).toBe('قبل يومين');
  });
  it('keeps English plain', () => {
    expect(formatRelativeDay(inDays(2), now, 'en')).toBe('In 2 days');
    expect(formatRelativeDay(inDays(12), now, 'en')).toBe('In 12 days');
    expect(formatRelativeDay(inDays(-5), now, 'en')).toBe('5 days ago');
  });
});
