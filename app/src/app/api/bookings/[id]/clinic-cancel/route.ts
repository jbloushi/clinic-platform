import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireStaff } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';
import { performCancellation } from '@/lib/booking/actions';
import { mayDecide } from '@/lib/booking/approval';

const bodySchema = z.object({ reason: z.string().trim().max(300).optional() });

/**
 * "Can't make it": the clinic cancels a confirmed visit. The patient is refunded in full
 * whatever the usual cut-off, and told, with other times and doctors to choose from.
 * A doctor can do this to their own visits; reception and admins to any.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const staff = await requireStaff(['doctor', 'reception', 'admin']);
  const { id } = await params;
  const parsed = bodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'invalid_input' }, { status: 400 });

  const booking = await prisma.bookingHold.findUnique({ where: { id } });
  if (!booking || !mayDecide(staff, booking)) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  if (booking.status !== 'confirmed') return NextResponse.json({ error: 'not_changeable', status: booking.status }, { status: 409 });
  if (booking.startAt.getTime() <= Date.now()) return NextResponse.json({ error: 'already_started' }, { status: 409 });

  const actor = `staff:${staff.id}`;
  await prisma.auditLog
    .create({ data: { actor, action: 'booking.clinic_cancelled', target: id, metadata: JSON.stringify({ reason: parsed.data.reason }) } })
    .catch(() => undefined);
  const { refundedMinor } = await performCancellation(booking, actor, { clinicInitiated: true });
  return NextResponse.json({ ok: true, refundedMinor });
}
