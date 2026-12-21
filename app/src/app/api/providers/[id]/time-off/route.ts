import { NextRequest, NextResponse } from 'next/server';
import { requireStaff } from '@/lib/auth/guards';
import { getDataProvider } from '@/lib/data';
import { addTimeOff, listTimeOff, removeTimeOff } from '@/lib/data/time-off';
import { timeOffSchema } from '@/lib/data/time-off-core';
import { clinicTodayKey } from '@/lib/clinic-time';
import { prisma } from '@/lib/db';

/** An admin manages any doctor's time off; a doctor manages only their own. */
async function authorise(id: string) {
  const staff = await requireStaff(['admin', 'doctor']);
  if (staff.role === 'doctor' && staff.practitionerId !== id) {
    return { error: NextResponse.json({ error: 'forbidden' }, { status: 403 }) } as const;
  }
  return { staff } as const;
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auth = await authorise(id);
  if ('error' in auth) return auth.error;
  return NextResponse.json({ timeOff: await listTimeOff(id, clinicTodayKey()) });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auth = await authorise(id);
  if ('error' in auth) return auth.error;

  const parsed = timeOffSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: 'invalid_input', message: parsed.error.issues[0]?.message ?? 'Check the dates' }, { status: 400 });
  }

  const entry = await addTimeOff({ specialistId: id, ...parsed.data, createdBy: `staff:${auth.staff.id}` });
  await prisma.auditLog
    .create({ data: { actor: `staff:${auth.staff.id}`, action: 'timeoff.added', target: id, metadata: JSON.stringify(parsed.data) } })
    .catch(() => undefined);

  // Nothing is cancelled for them: patients are already booked, so staff are told who needs moving.
  const dp = getDataProvider();
  const booked = await dp.getAppointments({ practitionerId: id, from: parsed.data.startDate, to: parsed.data.endDate }).catch(() => []);
  const affected = booked.filter((a) => a.status === 'confirmed' || a.status === 'pending_payment' || a.status === 'checked_in');
  return NextResponse.json({
    ok: true,
    id: entry.id,
    affected: affected.map((a) => ({ id: a.id, start: a.start, patientName: a.patientName ?? 'Patient', status: a.status })),
  });
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auth = await authorise(id);
  if ('error' in auth) return auth.error;
  const timeOffId = new URL(req.url).searchParams.get('timeOffId');
  if (!timeOffId) return NextResponse.json({ error: 'invalid_input' }, { status: 400 });
  return (await removeTimeOff(id, timeOffId))
    ? NextResponse.json({ ok: true })
    : NextResponse.json({ error: 'not_found' }, { status: 404 });
}
