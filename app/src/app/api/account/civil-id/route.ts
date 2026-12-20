import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { getSession } from '@/lib/auth/session';
import { clearCivilId, setCivilId } from '@/lib/patient/civil-id';

const bodySchema = z.object({ civilId: z.string().min(1).max(40) });

/** The signed-in patient's own Civil ID. Responses never contain the full number. */
export async function GET() {
  const session = await getSession();
  if (!session.patient) return NextResponse.json({ error: 'auth_required' }, { status: 401 });
  const row = await prisma.patientIdentity.findUnique({
    where: { id: session.patient.id },
    select: { civilIdLast4: true },
  });
  return NextResponse.json({ set: Boolean(row?.civilIdLast4), last4: row?.civilIdLast4 ?? null });
}

export async function PUT(req: NextRequest) {
  const session = await getSession();
  if (!session.patient) return NextResponse.json({ error: 'auth_required' }, { status: 401 });
  const parsed = bodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'empty' }, { status: 400 });

  const result = await setCivilId(session.patient.id, parsed.data.civilId, `patient:${session.patient.id}`);
  if (!result.ok) {
    const status = result.error === 'in_use' ? 409 : result.error === 'not_configured' ? 503 : 400;
    return NextResponse.json({ error: result.error }, { status });
  }
  return NextResponse.json({ ok: true, last4: result.last4 });
}

export async function DELETE() {
  const session = await getSession();
  if (!session.patient) return NextResponse.json({ error: 'auth_required' }, { status: 401 });
  await clearCivilId(session.patient.id, `patient:${session.patient.id}`);
  return NextResponse.json({ ok: true });
}
