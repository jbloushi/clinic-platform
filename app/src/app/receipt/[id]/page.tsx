import { notFound, redirect } from 'next/navigation';
import { getSession } from '@/lib/auth/session';
import { getDataProvider } from '@/lib/data';
import { prisma } from '@/lib/db';
import { formatCurrency, formatDateTime } from '@/lib/utils';
import { PrintButton } from './print-button';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Receipt', robots: { index: false } };

const METHOD: Record<string, string> = { card_mock: 'Card (online)', cash: 'Paid at the clinic', wallet: 'Wallet', transfer: 'Bank transfer' };

/**
 * A printable receipt for one payment. The patient who paid can open it, and so
 * can reception, finance and admins; nobody else.
 */
export default async function ReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await getSession();
  const staff = session.staff && ['reception', 'finance', 'admin'].includes(session.staff.role) ? session.staff : null;
  if (!staff && !session.patient) redirect(`/login`);

  const payment = await prisma.payment.findUnique({ where: { id } });
  if (!payment || (payment.status !== 'succeeded' && payment.status !== 'refunded')) notFound();
  if (!staff && payment.patientId !== session.patient!.id) notFound();

  const hold = payment.bookingHoldId ? await prisma.bookingHold.findUnique({ where: { id: payment.bookingHoldId } }) : null;
  const [identity, service, branch, dependent, doctor] = await Promise.all([
    payment.patientId ? prisma.patientIdentity.findUnique({ where: { id: payment.patientId }, select: { firstName: true, lastName: true, mobile: true } }) : null,
    hold?.serviceId ? prisma.service.findUnique({ where: { id: hold.serviceId }, select: { name: true } }) : null,
    hold?.branchId ? prisma.branch.findUnique({ where: { id: hold.branchId }, select: { nameEn: true } }) : null,
    hold?.dependentId ? prisma.patientDependent.findUnique({ where: { id: hold.dependentId }, select: { firstName: true, lastName: true } }) : null,
    hold ? getDataProvider().getPractitionerById(hold.practitionerId).catch(() => null) : null,
  ]);

  const number = `R-${payment.id.slice(-8).toUpperCase()}`;
  const net = payment.amountMinor - payment.refundedMinor;
  const rows: [string, string][] = [
    ['Receipt number', number],
    ['Date', formatDateTime((payment.paidAt ?? payment.createdAt).toISOString())],
    ['Received from', [identity?.firstName, identity?.lastName].filter(Boolean).join(' ') || '—'],
    ...(dependent ? ([['Visit for', `${dependent.firstName} ${dependent.lastName}`]] as [string, string][]) : []),
    ...(service ? ([['Service', service.name]] as [string, string][]) : []),
    ...(doctor ? ([['Doctor', `${doctor.title} ${doctor.firstName} ${doctor.lastName}`.trim()]] as [string, string][]) : []),
    ...(hold ? ([['Visit', formatDateTime(hold.startAt.toISOString())]] as [string, string][]) : []),
    ...(branch ? ([['Branch', branch.nameEn]] as [string, string][]) : []),
    ['Paid by', METHOD[payment.method] ?? payment.method.replace(/_/g, ' ')],
  ];

  return (
    <main className="mx-auto max-w-xl p-4 sm:p-8">
      <article className="rounded-lg border bg-white p-6 text-[#1d2623] shadow-sm print:border-0 print:shadow-none">
        <header className="flex items-start justify-between gap-4 border-b pb-4">
          <div>
            <h1 className="font-editorial text-2xl font-semibold">Receipt</h1>
            <p className="mt-1 text-sm text-[#55625e]">Payment received</p>
          </div>
          <p className="text-right text-sm font-semibold tabular-nums">{number}</p>
        </header>
        <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
          {rows.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-[#55625e]">{k}</dt>
              <dd className="text-right font-medium">{v}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-5 space-y-1.5 border-t pt-4 text-sm tabular-nums">
          <div className="flex justify-between"><span>Amount paid</span><span>{formatCurrency(payment.amountMinor, payment.currency)}</span></div>
          {payment.refundedMinor > 0 && (
            <div className="flex justify-between text-[#55625e]"><span>Refunded</span><span>− {formatCurrency(payment.refundedMinor, payment.currency)}</span></div>
          )}
          <div className="flex justify-between border-t pt-2 text-base font-semibold"><span>Total paid</span><span>{formatCurrency(net, payment.currency)}</span></div>
        </div>
      </article>
      <div className="mt-4 flex justify-end">
        <PrintButton />
      </div>
    </main>
  );
}
