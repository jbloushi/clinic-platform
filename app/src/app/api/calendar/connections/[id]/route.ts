import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireStaff } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';
import { ownConnection, publicView } from '@/lib/calendar/access';
import { disconnect, reconcileOne } from '@/lib/calendar/sync';

const patchSchema = z.object({ syncOutbound: z.boolean().optional(), syncInbound: z.boolean().optional(), syncNow: z.boolean().optional() });

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const staff = await requireStaff(['doctor', 'admin']);
  const { id } = await params;
  const connection = await ownConnection(staff, id);
  if (!connection) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  const parsed = patchSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'invalid_input' }, { status: 400 });

  const { syncNow, ...toggles } = parsed.data;
  if (Object.keys(toggles).length) {
    await prisma.calendarConnection.update({ where: { id }, data: toggles });
    // Turning blocking off must release the blocked times at once.
    if (toggles.syncInbound === false) await prisma.externalBusyBlock.deleteMany({ where: { connectionId: id } });
  }
  if (syncNow || toggles.syncInbound || toggles.syncOutbound) await reconcileOne(id);
  const fresh = await prisma.calendarConnection.findUnique({ where: { id } });
  return NextResponse.json({ ok: true, connection: fresh ? publicView(fresh) : null });
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const staff = await requireStaff(['doctor', 'admin']);
  const { id } = await params;
  if (!(await ownConnection(staff, id))) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  await disconnect(id);
  return NextResponse.json({ ok: true });
}
