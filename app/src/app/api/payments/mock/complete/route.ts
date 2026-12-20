import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { env } from '@/lib/env';
import { prisma } from '@/lib/db';
import { beginCardPayment, completePayment } from '@/lib/payments/checkout';

const bodySchema = z.object({ holdId: z.string().min(1), outcome: z.enum(['succeeded', 'failed']) });

/**
 * Settles the SIMULATED checkout (/pay/<holdId>). Exists only while
 * PAYMENTS_PROVIDER=mock; with a real gateway it answers 404 so it can never
 * be used to mark a real booking paid.
 *
 * The booking id acts as the capability — the same trust model as the payment
 * link itself, which has to work from WhatsApp on a phone with no website login.
 */
export async function POST(req: NextRequest) {
  if (env.PAYMENTS_PROVIDER !== 'mock') return NextResponse.json({ error: 'not_found' }, { status: 404 });
  const parsed = bodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'invalid_input' }, { status: 400 });
  const { holdId, outcome } = parsed.data;

  const begun = await beginCardPayment(holdId);
  if (!begun.ok) {
    const status = begun.reason === 'hold_not_found' ? 404 : 409;
    return NextResponse.json({ error: begun.reason }, { status });
  }
  const pending = await prisma.payment.findFirst({ where: { bookingHoldId: holdId, status: 'pending', method: 'card_mock' }, orderBy: { createdAt: 'desc' } });
  const payment = pending ?? begun.payment;

  const result = await completePayment(payment.id, outcome);
  if (!result.ok) return NextResponse.json({ error: result.reason, message: result.message }, { status: 502 });
  return NextResponse.json({ ok: true, outcome: result.outcome, redirect: result.outcome === 'confirmed' ? `/book/confirmed?id=${holdId}` : undefined });
}
