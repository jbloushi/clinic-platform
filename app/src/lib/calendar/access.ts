import { prisma } from '@/lib/db';
import type { SessionData } from '@/lib/auth/session';

type Staff = NonNullable<SessionData['staff']>;

/**
 * Whose calendar the signed-in staff member may manage: a doctor, their own
 * (the practitioner their account is linked to); an admin, any doctor's.
 */
export function resolveSpecialist(staff: Staff, requested?: string | null): string | null {
  if (staff.role === 'doctor') return staff.openemrUserId ?? null;
  if (staff.role === 'admin') return requested || null;
  return null;
}

export async function ownConnection(staff: Staff, connectionId: string) {
  const connection = await prisma.calendarConnection.findUnique({ where: { id: connectionId } });
  if (!connection) return null;
  if (staff.role === 'admin' || (staff.role === 'doctor' && staff.openemrUserId === connection.specialistOpenemrUuid)) return connection;
  return null;
}

/** What the browser may see of a connection — never credentials. */
export function publicView(c: {
  id: string;
  provider: string;
  accountLabel: string;
  calendarName: string | null;
  status: string;
  syncOutbound: boolean;
  syncInbound: boolean;
  lastSyncAt: Date | null;
  lastError: string | null;
}) {
  return {
    id: c.id,
    provider: c.provider,
    accountLabel: c.accountLabel,
    calendarName: c.calendarName,
    status: c.status,
    syncOutbound: c.syncOutbound,
    syncInbound: c.syncInbound,
    lastSyncAt: c.lastSyncAt?.toISOString() ?? null,
    lastError: c.lastError,
  };
}
