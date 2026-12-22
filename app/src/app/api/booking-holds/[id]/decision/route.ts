import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireStaff } from '@/lib/auth/guards';
import { decideApproval } from '@/lib/booking/approval';

const bodySchema = z.object({ decision: z.enum(['approve', 'decline']), note: z.string().trim().max(300).optional() });

/** Approve or decline a booking request. A doctor answers their own; reception and admins answer any. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const staff = await requireStaff(['doctor', 'reception', 'admin']);
  const { id } = await params;
  const parsed = bodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'invalid_input' }, { status: 400 });

  const result = await decideApproval({ holdId: id, decision: parsed.data.decision, staff, note: parsed.data.note });
  if (result.ok) return NextResponse.json(result);
  const status = result.reason === 'not_found' || result.reason === 'forbidden' ? 404 : 409;
  const message =
    result.reason === 'already_decided'
      ? 'Someone else has already answered this request.'
      : result.reason === 'lapsed'
        ? 'This request ran out of time and was released.'
        : 'Request not found.';
  return NextResponse.json({ error: result.reason, message }, { status });
}
