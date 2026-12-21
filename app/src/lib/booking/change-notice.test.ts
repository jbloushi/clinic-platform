import { describe, expect, it } from 'vitest';
import { DEFAULT_POLICY, changeOptions, describePolicy } from './policy-rules';
import { changeNotice, commitWarning, rescheduleClosedReason } from './change-notice';

// 2026-12-20 09:00 in Kuwait
const now = new Date('2026-12-20T06:00:00.000Z');
const inHours = (h: number) => new Date(now.getTime() + h * 3_600_000);
/** Cancel closes 48h ahead, rescheduling 24h ahead. */
const SPLIT = { ...DEFAULT_POLICY, cancelCutoffHours: 48, rescheduleCutoffHours: 24 };

describe('changeOptions', () => {
  it('is open exactly at the cutoff and closed a moment later', () => {
    const at = changeOptions(DEFAULT_POLICY, inHours(24), 0, now);
    expect([at.cancel.allowed, at.reschedule.allowed]).toEqual([true, true]);
    expect(at.cancelUntil).toEqual(now);
    const after = changeOptions(DEFAULT_POLICY, inHours(24), 0, new Date(now.getTime() + 1));
    expect([after.cancel.allowed, after.reschedule.allowed]).toEqual([false, false]);
  });
  it('checks cancelling and rescheduling separately', () => {
    const o = changeOptions(SPLIT, inHours(30), 0, now);
    expect([o.cancel.allowed, o.reschedule.allowed]).toEqual([false, true]);
  });
});

describe('changeNotice', () => {
  it('gives one deadline when both match, in clinic time', () => {
    const lines = changeNotice(changeOptions(DEFAULT_POLICY, inHours(48), 0, now), 'en');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^You can change or cancel until Mon, Dec 21 · 9:00\sAM\.$/);
  });
  it('gives each deadline when they differ', () => {
    const lines = changeNotice(changeOptions(SPLIT, inHours(96), 0, now), 'en');
    expect(lines[0]).toContain('change the time until Wed, Dec 23');
    expect(lines[1]).toContain('cancel until Tue, Dec 22');
  });
  it('says what is closed and what is still open', () => {
    const lines = changeNotice(changeOptions(SPLIT, inHours(30), 0, now), 'en');
    expect(lines[0]).toContain('change the time until');
    expect(lines[1]).toBe('This visit can no longer be cancelled online. Cancellation closes 2 days before the visit.');
  });
  it('merges both when they closed at the same cutoff', () => {
    expect(changeNotice(changeOptions(DEFAULT_POLICY, inHours(5), 0, now), 'en')).toEqual([
      'This visit can no longer be changed or cancelled online. Changes close 1 day before the visit.',
    ]);
  });
  it('explains the reschedule limit while cancelling stays open', () => {
    const o = changeOptions(DEFAULT_POLICY, inHours(48), DEFAULT_POLICY.maxReschedules, now);
    expect(rescheduleClosedReason(o, 'en')).toContain('maximum number of times');
    expect(changeNotice(o, 'en')[1]).toContain('You can cancel until');
  });
  it('says a started visit once, not twice', () => {
    expect(changeNotice(changeOptions(DEFAULT_POLICY, inHours(-1), 0, now), 'en')).toHaveLength(1);
  });
  it('uses Arabic wording and digits', () => {
    const closed = changeNotice(changeOptions({ ...DEFAULT_POLICY, cancelCutoffHours: 72, rescheduleCutoffHours: 72 }, inHours(5), 0, now), 'ar').join(' ');
    expect(closed).toContain('٣ أيام');
    expect(changeNotice(changeOptions(DEFAULT_POLICY, inHours(48), 0, now), 'ar').join(' ')).not.toMatch(/[0-9A-Za-z]/);
  });
});

describe('commitWarning', () => {
  it('is silent while changes stay open', () => {
    expect(commitWarning(changeOptions(DEFAULT_POLICY, inHours(48), 0, now), 'en')).toEqual([]);
  });
  it('warns before paying for a visit already inside the cutoff', () => {
    expect(commitWarning(changeOptions(DEFAULT_POLICY, inHours(5), 0, now), 'en')).toEqual([
      'This visit is less than 1 day away. Once booked, it can’t be changed or cancelled online.',
    ]);
    expect(commitWarning(changeOptions(SPLIT, inHours(30), 0, now), 'en')).toEqual([
      'This visit is less than 2 days away. Once booked, it can’t be cancelled online.',
    ]);
  });
});

describe('describePolicy deadlines', () => {
  it('states both deadlines when they differ, and one when they match', () => {
    const split = describePolicy(SPLIT, 'en');
    expect(split).toContain('Free cancellation until 2 days before your visit.');
    expect(split).toContain('Free rescheduling until 1 day before your visit.');
    expect(describePolicy(SPLIT, 'ar').filter((l) => l.includes('لين قبل'))).toHaveLength(2);
    expect(describePolicy(DEFAULT_POLICY, 'en')).toContain('Free cancellation or rescheduling until 1 day before your visit.');
  });
});
