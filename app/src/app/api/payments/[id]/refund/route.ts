import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireStaff } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';
import { refundPayment } from '@/lib/payments/checkout';

const bodySchema = z.object({
  amountMinor: z.number().int().positive(),
  reason: z.enum(['goodwill', 'duplicate_payment', 'service_not_provided', 'other']),
  note: z.string().trim().max(200).optional(),
});

/** A staff refund of all or part of a payment. Admins and finance only; recorded in the audit log. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const staff = await requireStaff(['admin', 'finance']);
  const { id } = await params;
  const parsed = bodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'invalid_input' }, { status: 400 });

  const payment = await prisma.payment.findUnique({ where: { id } });
  if (!payment) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  const refundable = payment.amountMinor - payment.refundedMinor;
  if (payment.status !== 'succeeded' && payment.status !== 'refunded') {
    return NextResponse.json({ error: 'not_refundable', message: 'Only a payment that was received can be refunded.' }, { status: 409 });
  }
  if (parsed.data.amountMinor > refundable) {
    return NextResponse.json({ error: 'too_much', message: 'That is more than is left to refund on this payment.', refundableMinor: refundable }, { status: 409 });
  }

  // The audit entry comes first: a refund that cannot be recorded does not happen.
  await prisma.auditLog.create({
    data: {
      actor: `staff:${staff.id}`,
      action: 'payment.refund',
      target: id,
      metadata: JSON.stringify({ amountMinor: parsed.data.amountMinor, reason: parsed.data.reason, note: parsed.data.note }),
    },
  });
  const refunded = await refundPayment(id, parsed.data.amountMinor, parsed.data.reason, `staff:${staff.id}`);
  if (refunded <= 0) return NextResponse.json({ error: 'not_refunded' }, { status: 409 });
  return NextResponse.json({ ok: true, refundedMinor: refunded });
}
