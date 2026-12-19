import type { Slot } from '@/lib/data/types';
import { resolvePolicy } from './policy';
import { slotWithinWindow } from './policy-rules';

/**
 * Mark slots outside the patient booking window (earliest / furthest booking)
 * as unavailable. Applied inside both data providers so every slot list —
 * doctor cards, pickers, reschedule screens — agrees with what the hold engine
 * will accept.
 */
export async function applyBookingWindow(
  slots: Slot[],
  opts?: { branchId?: string; serviceId?: string; ignorePolicy?: boolean },
): Promise<Slot[]> {
  if (!opts?.branchId || opts.ignorePolicy || slots.length === 0) return slots;
  const policy = await resolvePolicy({ branchId: opts.branchId, serviceId: opts.serviceId });
  const now = new Date();
  return slots.map((slot) => (slot.available && !slotWithinWindow(policy, slot.start, now) ? { ...slot, available: false } : slot));
}
