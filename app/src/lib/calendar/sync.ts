import type { BookingHold, CalendarConnection } from '@prisma/client';
import { prisma } from '@/lib/db';
import { encryptJson } from '@/lib/crypto';
import { bookingReference } from '@/lib/notify';
import { driverFor } from './drivers';
import { mergeBlocks } from './ics';
import { CalendarAuthError, clinicUid, type CalendarEventInput } from './types';

/**
 * Keeps doctors' external calendars and the clinic in step.
 *
 *  OUT: every confirmed booking becomes an entry in the doctor's calendar
 *       (time, service, branch, reference — never the patient's name); a
 *       cancelled, moved or released booking removes it.
 *  IN:  the doctor's busy times are cached (times only) and block the slots
 *       patients can pick, both when slots are listed and when a hold is made.
 *
 * Everything here is best-effort and idempotent: a failure never affects the
 * booking itself, is recorded on the connection for the doctor to see, and is
 * repaired by `reconcileAll()` on the next scheduled run.
 */

const BUSY_LOOKAHEAD_DAYS = 75;

export function eventFor(hold: BookingHold): CalendarEventInput {
  const minutes = Math.round((hold.endAt.getTime() - hold.startAt.getTime()) / 60_000);
  return {
    uid: clinicUid(hold.id),
    bookingId: hold.id,
    summary: `Clinic appointment · ${hold.serviceNameSnapshot ?? 'Consultation'}`,
    description: `Booking ${bookingReference(hold.id)} · ${minutes} min.\nPatient details are in the clinic system.`,
    location: hold.branchNameSnapshot ?? undefined,
    start: hold.startAt,
    end: hold.endAt,
  };
}

async function recordFailure(connection: CalendarConnection, error: unknown): Promise<void> {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`[calendar] ${connection.provider} sync failed for ${connection.specialistOpenemrUuid}:`, message);
  await prisma.calendarConnection
    .update({
      where: { id: connection.id },
      // Only a rejected login needs the doctor; anything else is retried automatically.
      data: { lastError: message.slice(0, 500), ...(error instanceof CalendarAuthError ? { status: 'error' } : {}) },
    })
    .catch(() => undefined);
}

async function markOk(connectionId: string): Promise<void> {
  await prisma.calendarConnection.update({ where: { id: connectionId }, data: { lastSyncAt: new Date(), lastError: null, status: 'active' } }).catch(() => undefined);
}

/* ------------------------------- outbound ------------------------------- */

/** Make every one of the doctor's calendars agree with this booking. */
export async function syncBooking(holdId: string): Promise<void> {
  const hold = await prisma.bookingHold.findUnique({ where: { id: holdId } });
  if (!hold) return;
  const connections = await prisma.calendarConnection.findMany({
    where: { OR: [{ specialistOpenemrUuid: hold.practitionerOpenemrId, status: 'active', syncOutbound: true }, { events: { some: { bookingId: holdId, deletedAt: null } } }] },
  });
  for (const connection of connections) await syncBookingTo(connection, hold);
}

async function syncBookingTo(connection: CalendarConnection, hold: BookingHold): Promise<void> {
  try {
    const existing = await prisma.calendarEvent.findUnique({ where: { connectionId_bookingId: { connectionId: connection.id, bookingId: hold.id } } });
    const live = existing && !existing.deletedAt ? existing : null;
    const wanted = hold.status === 'confirmed' && connection.status === 'active' && connection.syncOutbound && connection.specialistOpenemrUuid === hold.practitionerOpenemrId;
    const driver = driverFor(connection);

    if (wanted) {
      const entry = await driver.upsertEvent(eventFor(hold), live ? { externalId: live.externalId, etag: live.etag } : undefined);
      await prisma.calendarEvent.upsert({
        where: { connectionId_bookingId: { connectionId: connection.id, bookingId: hold.id } },
        create: { connectionId: connection.id, bookingId: hold.id, externalId: entry.externalId, etag: entry.etag, startAt: hold.startAt, endAt: hold.endAt },
        update: { externalId: entry.externalId, etag: entry.etag, startAt: hold.startAt, endAt: hold.endAt, deletedAt: null },
      });
    } else if (live) {
      await driver.deleteEvent({ externalId: live.externalId, etag: live.etag });
      await prisma.calendarEvent.update({ where: { id: live.id }, data: { deletedAt: new Date() } });
    } else {
      return;
    }
    await markOk(connection.id);
    // Our own change shouldn't leave stale busy time behind.
    if (connection.syncInbound) void refreshBusy(connection.id);
  } catch (error) {
    await recordFailure(connection, error);
  }
}

/** Fire-and-forget hook for the booking code paths. */
export function queueCalendarSync(holdId: string): void {
  void syncBooking(holdId).catch((e) => console.error('[calendar] sync crashed:', e));
}

/* -------------------------------- inbound -------------------------------- */

export async function refreshBusy(connectionId: string): Promise<{ ok: boolean; blocks?: number; error?: string }> {
  const connection = await prisma.calendarConnection.findUnique({ where: { id: connectionId } });
  if (!connection || connection.status !== 'active' || !connection.syncInbound) return { ok: false, error: 'not_active' };
  try {
    const from = new Date(Date.now() - 60 * 60_000);
    const to = new Date(Date.now() + BUSY_LOOKAHEAD_DAYS * 86_400_000);
    const blocks = mergeBlocks(await driverFor(connection).listBusy(from, to));
    await prisma.$transaction([
      prisma.externalBusyBlock.deleteMany({ where: { connectionId } }),
      prisma.externalBusyBlock.createMany({ data: blocks.map((b) => ({ connectionId, startAt: b.start, endAt: b.end })) }),
    ]);
    await markOk(connectionId);
    return { ok: true, blocks: blocks.length };
  } catch (error) {
    await recordFailure(connection, error);
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

/* ------------------------------- reconcile ------------------------------- */

/**
 * Scheduled repair + refresh (every ~10 minutes): re-send entries that failed,
 * remove entries for bookings that are no longer confirmed, and refresh busy
 * times that are older than a few minutes.
 */
export async function reconcileAll(): Promise<{ connections: number; outbound: number; busyRefreshed: number }> {
  const connections = await prisma.calendarConnection.findMany({ where: { status: 'active' } });
  let outbound = 0;
  let busyRefreshed = 0;
  for (const connection of connections) {
    if (connection.syncOutbound) {
      const [missing, stale] = await Promise.all([
        prisma.bookingHold.findMany({
          where: { practitionerOpenemrId: connection.specialistOpenemrUuid, status: 'confirmed', endAt: { gt: new Date() }, calendarEvents: { none: { connectionId: connection.id, deletedAt: null } } },
          take: 100,
        }),
        prisma.calendarEvent.findMany({ where: { connectionId: connection.id, deletedAt: null, booking: { status: { not: 'confirmed' } } }, include: { booking: true }, take: 100 }),
      ]);
      for (const hold of missing) await syncBookingTo(connection, hold);
      for (const ev of stale) await syncBookingTo(connection, ev.booking);
      // A moved booking keeps its id, so also fix entries whose time drifted.
      const drifted = await prisma.calendarEvent.findMany({ where: { connectionId: connection.id, deletedAt: null, booking: { status: 'confirmed' } }, include: { booking: true }, take: 200 });
      for (const ev of drifted) {
        if (ev.startAt.getTime() !== ev.booking.startAt.getTime() || ev.endAt.getTime() !== ev.booking.endAt.getTime()) await syncBookingTo(connection, ev.booking);
      }
      outbound += missing.length + stale.length;
    }
    if (connection.syncInbound && (!connection.lastSyncAt || Date.now() - connection.lastSyncAt.getTime() > 4 * 60_000)) {
      const r = await refreshBusy(connection.id);
      if (r.ok) busyRefreshed += 1;
    }
  }
  return { connections: connections.length, outbound, busyRefreshed };
}

/* ------------------------------ connections ------------------------------ */

export async function saveConnection(input: {
  specialistUuid: string;
  provider: 'google' | 'icloud' | 'caldav';
  accountLabel: string;
  calendarRef: string;
  calendarName?: string;
  credentials: unknown;
  connectedBy?: string;
}): Promise<CalendarConnection> {
  const data = {
    calendarRef: input.calendarRef,
    calendarName: input.calendarName,
    credentialsEnc: encryptJson(input.credentials),
    status: 'active',
    lastError: null,
    connectedBy: input.connectedBy,
  };
  const connection = await prisma.calendarConnection.upsert({
    where: { specialistOpenemrUuid_provider_accountLabel: { specialistOpenemrUuid: input.specialistUuid, provider: input.provider, accountLabel: input.accountLabel } },
    create: { specialistOpenemrUuid: input.specialistUuid, provider: input.provider, accountLabel: input.accountLabel, ...data },
    update: data,
  });
  // Bring the new calendar up to date right away: today's appointments out, busy times in.
  void (async () => {
    await reconcileOne(connection.id).catch(() => undefined);
  })();
  return connection;
}

export async function reconcileOne(connectionId: string): Promise<void> {
  const connection = await prisma.calendarConnection.findUnique({ where: { id: connectionId } });
  if (!connection || connection.status !== 'active') return;
  if (connection.syncOutbound) {
    const holds = await prisma.bookingHold.findMany({ where: { practitionerOpenemrId: connection.specialistOpenemrUuid, status: 'confirmed', endAt: { gt: new Date() } }, take: 300 });
    for (const hold of holds) await syncBookingTo(connection, hold);
  }
  if (connection.syncInbound) await refreshBusy(connection.id);
}

/** Disconnect: remove the clinic's entries from their calendar (best effort), then forget the credentials. */
export async function disconnect(connectionId: string): Promise<void> {
  const connection = await prisma.calendarConnection.findUnique({ where: { id: connectionId } });
  if (!connection) return;
  if (connection.status === 'active') {
    try {
      const driver = driverFor(connection);
      const events = await prisma.calendarEvent.findMany({ where: { connectionId, deletedAt: null } });
      for (const ev of events) await driver.deleteEvent({ externalId: ev.externalId, etag: ev.etag }).catch(() => undefined);
    } catch {
      /* credentials already unusable — nothing more to clean up remotely */
    }
  }
  await prisma.calendarConnection.delete({ where: { id: connectionId } });
}
