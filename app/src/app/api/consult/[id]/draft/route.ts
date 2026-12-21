import { NextRequest, NextResponse } from 'next/server';
import { requireStaff } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';
import { getDataProvider } from '@/lib/data';
import { canOpenChart } from '@/lib/clinical/access';

const MAX_BYTES = 60_000;

/**
 * Keep an unsigned note on the server. Only the doctor treating the patient (or an
 * admin) may, the same rule as opening the chart, and it never touches a visit that
 * has already been signed.
 */
export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const staff = await requireStaff(['doctor', 'admin']);
  const { id } = await params;
  const raw = await req.text();
  if (raw.length > MAX_BYTES) return NextResponse.json({ error: 'too_large' }, { status: 413 });
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: 'invalid_input' }, { status: 400 });
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return NextResponse.json({ error: 'invalid_input' }, { status: 400 });

  const appointment = await getDataProvider().getAppointmentById(id);
  if (!appointment || appointment.status === 'completed') return NextResponse.json({ error: 'not_found' }, { status: 404 });
  if (!(await canOpenChart(staff, appointment.patientId))) return NextResponse.json({ error: 'forbidden' }, { status: 403 });

  const saved = await prisma.consultDraft.upsert({
    where: { appointmentId_staffId: { appointmentId: id, staffId: staff.id } },
    create: { appointmentId: id, staffId: staff.id, body: JSON.stringify(body) },
    update: { body: JSON.stringify(body) },
  });
  return NextResponse.json({ ok: true, savedAt: saved.updatedAt.toISOString() });
}
