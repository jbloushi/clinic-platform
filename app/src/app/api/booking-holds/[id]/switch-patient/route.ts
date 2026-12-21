import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { getSession } from '@/lib/auth/session';
import { releaseHoldIdentity } from '@/lib/booking/hold-identity';

/**
 * "Not you?" — hand a held time over to someone else on the same device.
 *
 * Detaches the signed-in patient from the hold (the time stays reserved) and
 * signs them out, so the details step starts again with the normal form and a
 * fresh verification code. Allowed only for the patient the hold is attached
 * to, and only before payment has started.
 */
export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session.patient) return NextResponse.json({ error: 'auth_required' }, { status: 401 });

  const { id } = await params;
  const patientId = session.patient.id;
  const result = await releaseHoldIdentity(id, patientId);
  if (!result.ok) {
    return NextResponse.json({ error: result.reason }, { status: result.reason === 'not_found' ? 404 : 409 });
  }

  session.patient = undefined;
  await session.save();
  await prisma.auditLog
    .create({ data: { actor: `patient:${patientId}`, action: 'booking_hold.identity_released', target: id, metadata: '{}' } })
    .catch(() => undefined);

  return NextResponse.json({ ok: true });
}
