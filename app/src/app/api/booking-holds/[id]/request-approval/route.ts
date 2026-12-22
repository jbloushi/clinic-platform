import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth/session';
import { requestApproval } from '@/lib/booking/approval';

/** The signed-in patient sends their booking as a request for approval. */
export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await getSession();
  if (!session.patient) return NextResponse.json({ error: 'auth_required' }, { status: 401 });

  const result = await requestApproval(id, session.patient.id);
  if (result.ok) return NextResponse.json({ ok: true, deadline: result.deadline.toISOString(), alreadyRequested: result.alreadyRequested });
  const status = result.reason === 'not_found' ? 404 : 409;
  return NextResponse.json({ error: result.reason }, { status });
}
