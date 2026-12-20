import { revalidatePath } from 'next/cache';
import { Card, CardContent } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/domain/page-header';
import { EmptyState } from '@/components/domain/states';
import { prisma } from '@/lib/db';
import { formatCurrency, formatDateTime } from '@/lib/utils';
import { requireStaff } from '@/lib/auth/guards';
import { finalizeBooking } from '@/lib/data/finalization';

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
      <PageHeader title="Billing & payments" description="Payments recorded in the platform. OpenEMR billing sync is planned for Phase 3." />

      <Card>
        <CardContent className="pt-6">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Total collected</p>
          <p className="text-2xl font-semibold tabular-nums">{formatCurrency(total)}</p>
        </CardContent>
      </Card>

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
                    <Badge variant={p.status === 'succeeded' ? 'secondary' : 'outline'}>{p.status}</Badge>
                    {p.refundedMinor > 0 && (
                      <span className="ms-2 text-xs text-muted-foreground">−{formatCurrency(p.refundedMinor, p.currency)} returned</span>
                    )}
                  </TableCell>
                  <TableCell>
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
