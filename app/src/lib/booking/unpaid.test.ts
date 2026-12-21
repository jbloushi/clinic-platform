import { describe, expect, it } from 'vitest';
import { unpaidState } from './unpaid';

const now = new Date('2026-12-21T06:00:00.000Z');
const at = (minutes: number) => new Date(now.getTime() + minutes * 60_000);

describe('unpaidState', () => {
  it('is open while the reservation lasts, for held and pending-payment bookings', () => {
    expect(unpaidState('held', at(10), now)).toBe('open');
    expect(unpaidState('pending_payment', at(90), now)).toBe('open');
  });
  it('lapses at the deadline itself, before the cleanup job has run', () => {
    expect(unpaidState('held', now, now)).toBe('lapsed');
    expect(unpaidState('pending_payment', at(-1), now)).toBe('lapsed');
  });
  it('ignores bookings that are not waiting for payment', () => {
    for (const status of ['confirmed', 'cancelled', 'expired', 'completed', 'finalization_failed']) {
      expect(unpaidState(status, at(-60), now)).toBeNull();
    }
  });
});
