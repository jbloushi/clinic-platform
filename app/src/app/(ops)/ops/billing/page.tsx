import { revalidatePath } from 'next/cache';
import { Card, CardContent } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { PaymentStatusBadge } from '@/components/domain/payment-status-badge';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/domain/page-header';
import { EmptyState } from '@/components/domain/states';
import { prisma } from '@/lib/db';
import { formatCurrency, formatDateTime } from '@/lib/utils';
import { requireStaff } from '@/lib/auth/guards';
import { finalizeBooking } from '@/lib/data/finalization';
import Link from 'next/link';
import { clinicDayRange, clinicTodayKey } from '@/lib/clinic-time';
import { minorPerMajor } from '@/lib/utils';
import { RefundForm } from './refund-form';

export const dynamic = 'force-dynamic';

async function markCashPaid(formData: FormData) {
  'use server';
  await requireStaff(['admin', 'reception', 'finance']);
  const paymentId = String(formData.get('paymentId'));
  const payment = await prisma.payment.update({ where: { id: paymentId }, data: { status: 'succeeded', paidAt: new Date() } });
  if (payment.bookingHoldId) await finalizeBooking(payment.bookingHoldId);
  revalidatePath('/ops/billing');
}

export default async function BillingPage() {
  const staff = await requireStaff(['admin', 'reception', 'finance']);
  const canRefund = staff.role === 'admin' || staff.role === 'finance';
  const today = clinicDayRange(clinicTodayKey());
  const [cashToday, onlineToday, cashWaiting] = await Promise.all([
    prisma.payment.findMany({ where: { method: 'cash', status: { in: ['succeeded', 'refunded'] }, paidAt: { gte: today.start, lt: today.end } }, select: { amountMinor: true, refundedMinor: true } }),
    prisma.payment.findMany({ where: { method: { not: 'cash' }, status: { in: ['succeeded', 'refunded'] }, paidAt: { gte: today.start, lt: today.end } }, select: { amountMinor: true, refundedMinor: true } }),
    prisma.payment.count({ where: { method: 'cash', status: 'pending' } }),
  ]);
  const sum = (rows: { amountMinor: number; refundedMinor: number }[]) => rows.reduce((s, r) => s + r.amountMinor - r.refundedMinor, 0);
  const payments = await prisma.payment.findMany({
    orderBy: { createdAt: 'desc' },
    take: 100,
  });
  // Collected = paid minus anything given back.
  const total = payments
    .filter((p) => p.status === 'succeeded' || p.status === 'refunded')
    .reduce((s, p) => s + p.amountMinor - p.refundedMinor, 0);

  return (
    <div className="space-y-6">
      <PageHeader title="Billing & payments" description="Every payment recorded in the platform." />

      <div className="grid gap-3 sm:grid-cols-3">
        <Card>
          <CardContent className="pt-6">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Total collected</p>
            <p className="text-2xl font-semibold tabular-nums">{formatCurrency(total)}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Cash today</p>
            <p className="text-2xl font-semibold tabular-nums">{formatCurrency(sum(cashToday))}</p>
            <p className="mt-1 text-xs text-muted-foreground">{cashToday.length} received · {cashWaiting} still to collect at the clinic</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Online today</p>
            <p className="text-2xl font-semibold tabular-nums">{formatCurrency(sum(onlineToday))}</p>
            <p className="mt-1 text-xs text-muted-foreground">{onlineToday.length} payments</p>
          </CardContent>
        </Card>
      </div>

      <Card>
        {payments.length === 0 ? (
          <CardContent className="p-0">
            <EmptyState title="No payments yet" description="Bookings and manual payments will show up here." />
          </CardContent>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Amount</TableHead>
                <TableHead>Method</TableHead>
                <TableHead>Status</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {payments.map((p) => (
                <TableRow key={p.id}>
                  <TableCell>{formatDateTime(p.createdAt.toISOString())}</TableCell>
                  <TableCell className="font-medium">{formatCurrency(p.amountMinor, p.currency)}</TableCell>
                  <TableCell className="text-muted-foreground">
                    {p.method === 'card_mock' ? 'Card (simulated KNET)' : p.method === 'cash' ? 'Pay at clinic' : p.method.replace(/_/g, ' ')}
                  </TableCell>
                  <TableCell>
                    <PaymentStatusBadge status={p.status} />
                    {p.refundedMinor > 0 && (
                      <span className="ms-2 text-xs text-muted-foreground">−{formatCurrency(p.refundedMinor, p.currency)} returned</span>
                    )}
                  </TableCell>
                  <TableCell className="space-y-1">
                    {(p.status === 'succeeded' || p.status === 'refunded') && (
                      <Link href={`/receipt/${p.id}`} className="inline-flex min-h-[44px] items-center text-sm font-semibold text-primary hover:underline">
                        Receipt
                      </Link>
                    )}
                    {canRefund && (p.status === 'succeeded' || p.status === 'refunded') && p.amountMinor - p.refundedMinor > 0 && (
                      <RefundForm paymentId={p.id} refundableMinor={p.amountMinor - p.refundedMinor} currency={p.currency} decimals={Math.round(Math.log10(minorPerMajor(p.currency)))} />
                    )}
                    {p.status === 'pending' && p.method === 'cash' && (
                      <form action={markCashPaid}>
                        <input type="hidden" name="paymentId" value={p.id} />
                        <Button type="submit" size="sm" variant="outline">
                          Mark paid
                        </Button>
                      </form>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
    </div>
  );
}
