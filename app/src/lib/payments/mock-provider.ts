import { prisma } from '@/lib/db';
import type { PaymentProvider, PaymentSession, PaymentSessionInput } from './provider';

/**
 * `PAYMENTS_PROVIDER=mock` (default) — a simulated gateway that behaves like a
 * redirect gateway (KNET, cards): `card` returns a `pending` payment and a URL
 * to the simulated checkout (/pay/<holdId>), where a tester chooses "paid" or
 * "failed". `cash` stays `pending` until staff marks it paid in /ops/billing.
 *
 * No card or PIN data is ever collected, and the checkout page says plainly
 * that it is a test. The real KNET adapter replaces this one behind the same
 * interface; nothing outside src/lib/payments knows the difference.
 */
export class MockPaymentProvider implements PaymentProvider {
  async createSession(input: PaymentSessionInput): Promise<PaymentSession> {
    const isCash = input.method === 'cash';
    const payment = await prisma.payment.create({
      data: {
        bookingHoldId: input.bookingHoldId,
        amountMinor: input.amountMinor,
        currency: input.currency,
        method: isCash ? 'cash' : 'card_mock',
        status: 'pending',
      },
    });
    return {
      paymentId: payment.id,
      status: 'pending',
      redirectUrl: isCash ? undefined : `/pay/${input.bookingHoldId}`,
    };
  }

  async verifySession(paymentId: string): Promise<PaymentSession> {
    const payment = await prisma.payment.findUnique({ where: { id: paymentId } });
    if (!payment) throw new Error('payment_not_found');
    return { paymentId: payment.id, status: payment.status as PaymentSession['status'] };
  }

  async refund(): Promise<{ ok: boolean }> {
    // Nothing moved, so nothing to send back; the refund is recorded by the caller.
    return { ok: true };
  }

  async handleWebhook(): Promise<null> {
    // The simulated checkout completes through /api/payments/mock/complete instead.
    return null;
  }
}
