import type { Slot } from '@/lib/data/types';
import { prisma } from '@/lib/db';
import { driverFor } from './drivers';

/**
 * A doctor's busy time in their own calendar blocks patients from booking it.
 * Two layers, like the travel buffer: slot lists read a cache that is refreshed
 * every few minutes; the moment a hold is created the doctor's calendar is also
 * asked directly when the cache is stale, so a meeting added a minute ago still
 * wins. The live check fails open — a slow or down calendar never stops
 * patients from booking.
 */

const LIVE_CHECK_STALE_MS = 3 * 60_000;
const LIVE_CHECK_TIMEOUT_MS = 4_000;

const activeInbound = (uuid: string) => ({ specialistOpenemrUuid: uuid, status: 'active', syncInbound: true });

/** Mark slots overlapping the doctor's external busy time as unavailable. */
export async function applyExternalBusy(slots: Slot[], specialistUuid: string): Promise<Slot[]> {
  if (slots.length === 0) return slots;
  const from = new Date(Math.min(...slots.map((s) => Date.parse(s.start))));
  const to = new Date(Math.max(...slots.map((s) => Date.parse(s.end))));
  const blocks = await prisma.externalBusyBlock.findMany({
    where: { connection: activeInbound(specialistUuid), startAt: { lt: to }, endAt: { gt: from } },
    select: { startAt: true, endAt: true },
  });
  if (blocks.length === 0) return slots;
  return slots.map((slot) => {
    if (!slot.available) return slot;
    const s = Date.parse(slot.start);
    const e = Date.parse(slot.end);
    return blocks.some((b) => b.startAt.getTime() < e && b.endAt.getTime() > s) ? { ...slot, available: false } : slot;
  });
}

/** Is the doctor busy in an external calendar during [start, end)? */
export async function hasExternalBusy(specialistUuid: string, start: Date, end: Date): Promise<boolean> {
  const connections = await prisma.calendarConnection.findMany({ where: activeInbound(specialistUuid) });
  if (connections.length === 0) return false;

  const cached = await prisma.externalBusyBlock.count({
    where: { connectionId: { in: connections.map((c) => c.id) }, startAt: { lt: end }, endAt: { gt: start } },
  });
  if (cached > 0) return true;

  const stale = connections.filter((c) => !c.lastSyncAt || Date.now() - c.lastSyncAt.getTime() > LIVE_CHECK_STALE_MS);
  const results = await Promise.all(
    stale.map(async (connection) => {
      try {
        const blocks = await Promise.race([
          driverFor(connection).listBusy(start, end),
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), LIVE_CHECK_TIMEOUT_MS)),
        ]);
        return blocks.some((b) => b.start < end && b.end > start);
      } catch {
        return false; // fail open
      }
    }),
  );
  return results.some(Boolean);
}
