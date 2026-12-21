import { notFound } from 'next/navigation';
import { requireStaff } from '@/lib/auth/guards';
import { getDataProvider } from '@/lib/data';
import { prisma } from '@/lib/db';
import { canOpenChart, logChartAccess } from '@/lib/clinical/access';
import { formatDate, formatDateTime } from '@/lib/utils';
import { PrintButton } from './print-button';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Prescription', robots: { index: false } };

/**
 * A printable prescription: every prescription from the same visit as the one
 * opened, with the patient and the prescriber. Only the doctor who wrote it or an
 * admin may open it, and opening it counts as viewing the chart.
 */
export default async function PrescriptionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const staff = await requireStaff(['doctor', 'admin']);
  const order = await prisma.chartOrder.findUnique({ where: { id } });
  if (!order || order.type !== 'prescription') notFound();
  if (staff.role !== 'admin' && order.orderedBy !== `staff:${staff.id}`) notFound();
  if (!(await canOpenChart(staff, order.patientId))) notFound();
  await logChartAccess(staff, order.patientId, 'view_chart', `print prescription ${id}`);

  const same = await prisma.chartOrder.findMany({
    where: order.encounterId
      ? { type: 'prescription', encounterId: order.encounterId, status: { not: 'cancelled' } }
      : { id, status: { not: 'cancelled' } },
    orderBy: { createdAt: 'asc' },
  });
  const dp = getDataProvider();
  const patient = await dp.getPatientById(order.patientId).catch(() => null);
  const doctor = staff.role === 'admin' ? null : await dp.getPractitionerById(staff.practitionerId ?? '').catch(() => null);

  return (
    <main className="mx-auto max-w-xl p-4 sm:p-8">
      <article className="rounded-lg border bg-white p-6 text-[#1d2623] shadow-sm print:border-0 print:shadow-none">
        <header className="border-b pb-4">
          <h1 className="font-editorial text-2xl font-semibold">Prescription</h1>
          <p className="mt-1 text-sm text-[#55625e]">{formatDateTime(order.createdAt.toISOString())}</p>
        </header>
        <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 text-sm">
          <dt className="text-[#55625e]">Patient</dt>
          <dd className="text-right font-medium">{patient ? `${patient.firstName} ${patient.lastName}` : '—'}</dd>
          {patient?.dateOfBirth && (
            <>
              <dt className="text-[#55625e]">Date of birth</dt>
              <dd className="text-right font-medium">{formatDate(patient.dateOfBirth)}</dd>
            </>
          )}
          {patient?.mrn && (
            <>
              <dt className="text-[#55625e]">Record number</dt>
              <dd className="text-right font-medium">{patient.mrn}</dd>
            </>
          )}
          <dt className="text-[#55625e]">Prescribed by</dt>
          <dd className="text-right font-medium">{doctor ? `${doctor.title} ${doctor.firstName} ${doctor.lastName}`.trim() : order.orderedByName ?? '—'}</dd>
        </dl>
        <ol className="mt-5 list-decimal space-y-2 border-t pt-4 pl-5 text-sm">
          {same.map((o) => (
            <li key={o.id} className="break-words font-medium">{o.text}</li>
          ))}
        </ol>
        <div className="mt-12 border-t pt-2 text-xs text-[#55625e]">Signature</div>
      </article>
      <div className="mt-4 flex justify-end">
        <PrintButton />
      </div>
    </main>
  );
}
