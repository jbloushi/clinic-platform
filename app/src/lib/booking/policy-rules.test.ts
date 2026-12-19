import { describe, expect, it } from 'vitest';
import {
  DEFAULT_POLICY,
  cancellationTerms,
  checkBookingWindow,
  describePolicy,
  mergePolicies,
  paymentDeadline,
  paymentReminderTimes,
  rescheduleTerms,
} from './policy-rules';

const now = new Date('2026-12-20T06:00:00.000Z');
const inHours = (h: number) => new Date(now.getTime() + h * 3_600_000);

describe('mergePolicies', () => {
  it('lets the most specific row win per field and records the source', () => {
    const p = mergePolicies([
      { scope: 'CLINIC', ...DEFAULT_POLICY },
      { scope: 'BRANCH', cancelCutoffHours: 48, paymentRequired: null },
      { scope: 'SERVICE', cancelCutoffHours: 72 },
      { scope: 'DEPARTMENT', maxReschedules: 1 },
    ]);
    expect(p.cancelCutoffHours).toBe(72);
    expect(p.sources.cancelCutoffHours).toBe('SERVICE');
    expect(p.maxReschedules).toBe(1);
    expect(p.sources.maxReschedules).toBe('DEPARTMENT');
    expect(p.paymentRequired).toBe(true); // null inherits
    expect(p.sources.paymentRequired).toBe('CLINIC');
  });

  it('ignores inactive overrides and falls back to defaults', () => {
    const p = mergePolicies([{ scope: 'BRANCH', active: false, minLeadMinutes: 999 }]);
    expect(p.minLeadMinutes).toBe(DEFAULT_POLICY.minLeadMinutes);
    expect(p.sources.minLeadMinutes).toBe('DEFAULT');
  });

  it('normalizes reminder lists', () => {
    expect(mergePolicies([{ scope: 'CLINIC', paymentReminderMinutes: [90, '30', 90, -5] }]).paymentReminderMinutes).toEqual([30, 90]);
  });
});

describe('booking window', () => {
  it('enforces earliest and furthest booking', () => {
    expect(checkBookingWindow(DEFAULT_POLICY, inHours(1), now)).toEqual({ ok: false, reason: 'too_soon', minLeadMinutes: 120 });
    expect(checkBookingWindow(DEFAULT_POLICY, inHours(3), now).ok).toBe(true);
    expect(checkBookingWindow(DEFAULT_POLICY, inHours(61 * 24), now)).toEqual({ ok: false, reason: 'too_far', maxAdvanceDays: 60 });
  });
});

describe('payment deadline', () => {
  it('is 2h after booking, or 1h before the visit if sooner', () => {
    expect(paymentDeadline(DEFAULT_POLICY, now, inHours(48))!.toISOString()).toBe(inHours(2).toISOString());
    expect(paymentDeadline(DEFAULT_POLICY, now, inHours(2.5))!.toISOString()).toBe(inHours(1.5).toISOString());
  });
  it('is null when payment is not required', () => {
    expect(paymentDeadline({ ...DEFAULT_POLICY, paymentRequired: false }, now, inHours(48))).toBeNull();
  });
  it('only schedules reminders before the deadline', () => {
    const deadline = inHours(1);
    expect(paymentReminderTimes(DEFAULT_POLICY, now, deadline).map((r) => r.offsetMinutes)).toEqual([30]);
  });
});

describe('changes', () => {
  it('allows on-time cancellation with a full refund and blocks late ones', () => {
    expect(cancellationTerms(DEFAULT_POLICY, inHours(30), now)).toEqual({ allowed: true, refundPercent: 100 });
    expect(cancellationTerms(DEFAULT_POLICY, inHours(10), now)).toEqual({ allowed: false, reason: 'past_cutoff', cutoffHours: 24 });
  });
  it('caps reschedules', () => {
    expect(rescheduleTerms(DEFAULT_POLICY, inHours(48), 1, now).allowed).toBe(true);
    expect(rescheduleTerms(DEFAULT_POLICY, inHours(48), 2, now)).toEqual({ allowed: false, reason: 'too_many_reschedules', maxReschedules: 2 });
  });
});

describe('describePolicy', () => {
  it('produces Arabic lines', () => {
    expect(describePolicy(DEFAULT_POLICY, 'ar')[0]).toContain('ساعتين');
  });
});
