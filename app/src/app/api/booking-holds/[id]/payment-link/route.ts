import { NextResponse } from 'next/server';
import { requireStaff } from '@/lib/auth/guards';
import { requestPaymentOnWhatsApp } from '@/lib/payments/checkout';

/**
 * Reception sends (or re-sends) the patient their payment link on WhatsApp.
 * Starts the payment deadline from now, per the booking policy.
 */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  await requireStaff(['admin', 'reception']);
  const { id } = await params;
  const result = await requestPaymentOnWhatsApp(id);
  if (!result.ok) {
    const status = result.reason === 'hold_not_found' ? 404 : 409;
    return NextResponse.json({ error: result.reason }, { status });
  }
  return NextResponse.json({ ok: true, payBy: result.deadline.toISOString() });
}
