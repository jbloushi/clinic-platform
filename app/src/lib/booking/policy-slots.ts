import type { Slot } from '@/lib/data/types';
import { prisma } from '@/lib/db';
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

/**
 * A slot someone has reserved but not yet paid for (or is still filling in
 * their details for) isn't free — listing it only sends the next patient to a
 * "just taken" message. Confirmed bookings are already excluded by the
 * providers (they are appointments); this covers the provisional ones.
 */
export async function applyHeldSlots(slots: Slot[]): Promise<Slot[]> {
  if (slots.length === 0) return slots;
  const uuid = slots[0].practitionerId;
  const from = new Date(Math.min(...slots.map((s) => Date.parse(s.start))));
  const to = new Date(Math.max(...slots.map((s) => Date.parse(s.end))));
  const holds = await prisma.bookingHold.findMany({
    where: { practitionerOpenemrId: uuid, status: { in: ['held', 'pending_payment'] }, holdExpiresAt: { gt: new Date() }, startAt: { lt: to }, endAt: { gt: from } },
    select: { startAt: true, endAt: true },
  });
  if (holds.length === 0) return slots;
  return slots.map((slot) => {
    if (!slot.available) return slot;
    const s = Date.parse(slot.start);
    const e = Date.parse(slot.end);
    return holds.some((h) => h.startAt.getTime() < e && h.endAt.getTime() > s) ? { ...slot, available: false } : slot;
  });
}
