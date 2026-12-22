import { describe, expect, it } from 'vitest';
import { approvalDeadline, deadlineToShow, DEFAULT_POLICY, type PolicyRules } from './policy-rules';

// Kuwait is UTC+3, so 21:00 UTC on the 9th is midnight at the start of the 10th.
const at = (iso: string) => new Date(iso);
const policy = (over: Partial<PolicyRules> = {}): PolicyRules => ({ ...DEFAULT_POLICY, approvalEndOfDay: true, approvalHours: 24, paymentDeadlineBeforeVisitMinutes: 60, ...over });

describe('approvalDeadline', () => {
  it('ends at midnight, clinic time, on the day the request was made', () => {
    // Requested 10:00 Kuwait on the 9th, visit in four days.
    const d = approvalDeadline(policy(), at('2031-05-09T07:00:00Z'), at('2031-05-13T07:00:00Z'));
    expect(d?.toISOString()).toBe('2031-05-09T21:00:00.000Z');
  });

  it('uses a number of hours when end-of-day is off', () => {
    const d = approvalDeadline(policy({ approvalEndOfDay: false, approvalHours: 6 }), at('2031-05-09T07:00:00Z'), at('2031-05-13T07:00:00Z'));
    expect(d?.toISOString()).toBe('2031-05-09T13:00:00.000Z');
  });

  it('never runs past the point where there is still time to pay before the visit', () => {
    // Visit tomorrow 09:00 Kuwait; payment must land 60 minutes before, so approval is due by 08:00 tomorrow... but midnight comes first.
    expect(approvalDeadline(policy(), at('2031-05-09T07:00:00Z'), at('2031-05-10T06:00:00Z'))?.toISOString()).toBe('2031-05-09T21:00:00.000Z');
    // Visit this evening 18:00 Kuwait: the margin (60 min) is earlier than midnight.
    expect(approvalDeadline(policy(), at('2031-05-09T07:00:00Z'), at('2031-05-09T15:00:00Z'))?.toISOString()).toBe('2031-05-09T14:00:00.000Z');
  });

  it('keeps at least 30 minutes for payment even when the policy margin is smaller', () => {
    const d = approvalDeadline(policy({ paymentDeadlineBeforeVisitMinutes: 0 }), at('2031-05-09T07:00:00Z'), at('2031-05-09T15:00:00Z'));
    expect(d?.toISOString()).toBe('2031-05-09T14:30:00.000Z');
  });

  it('refuses a request when there is under 15 minutes left to answer', () => {
    // Requested at 23:50 Kuwait: ten minutes to midnight.
    expect(approvalDeadline(policy(), at('2031-05-09T20:50:00Z'), at('2031-05-15T07:00:00Z'))).toBeNull();
    // Visit in 80 minutes with a 60 minute margin leaves 20, which is enough; in 70 leaves 10, which is not.
    expect(approvalDeadline(policy(), at('2031-05-09T07:00:00Z'), at('2031-05-09T08:20:00Z'))).not.toBeNull();
    expect(approvalDeadline(policy(), at('2031-05-09T07:00:00Z'), at('2031-05-09T08:10:00Z'))).toBeNull();
  });
});

describe('deadlineToShow', () => {
  it('shows midnight as 11:59 PM of the day that ends, and leaves other times alone', () => {
    expect(deadlineToShow(new Date('2031-05-09T21:00:00Z')).toISOString()).toBe('2031-05-09T20:59:00.000Z'); // midnight Kuwait -> 23:59 the day before
    expect(deadlineToShow(new Date('2031-05-09T14:30:00Z')).toISOString()).toBe('2031-05-09T14:30:00.000Z');
  });
});
