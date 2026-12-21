import { notFound, redirect } from 'next/navigation';
import { BookShell } from '@/components/domain/book-shell';
import { ChangeClosed } from '@/components/domain/change-closed';
import { bookingChangeOptions, branchContact, CHANGEABLE_STATUSES } from '@/lib/booking/change-options';
import { rescheduleClosedReason } from '@/lib/booking/change-notice';
import { prisma } from '@/lib/db';
import { requirePatient } from '@/lib/auth/guards';
import { listBranches } from '@/lib/data/reference-repo';
import { ChangeFlow } from './change-flow';
import { holdLabels } from '@/lib/booking/hold-labels';
import { getT } from '@/lib/i18n/server';

export const dynamic = 'force-dynamic';

/**
 * The flexible counterpart to the same-doctor `../page.tsx` reschedule —
 * branch, service, and doctor may all change here. Routes through
 * `POST /api/booking-holds/[id]/reschedule`; the same-doctor page uses
 * `PATCH /api/bookings/[id]`. Both end in `reschedule.ts`.
 */
export default async function ChangeReschedulePage({ params }: { params: Promise<{ id: string }> }) {
  const { t, locale } = await getT();
  const { id } = await params;
  const patient = await requirePatient();

  const booking = await prisma.bookingHold.findFirst({
    where: { id, patientIdentityId: patient.id },
  });
  if (!booking) notFound();
  if (!CHANGEABLE_STATUSES.has(booking.status) || booking.startAt.getTime() <= Date.now()) {
    redirect('/account/appointments');
  }

  const closedReason = rescheduleClosedReason(await bookingChangeOptions(booking), locale);
  if (closedReason) {
    return (
      <BookShell embedded backHref="/account/appointments" backLabel={t('resched.back')} title={t('resched.closedTitle')}>
        <ChangeClosed reason={closedReason} contact={await branchContact(booking.branchId, locale)} />
      </BookShell>
    );
  }

  const branches = await listBranches({ publishedOnly: true });
  const labels = await holdLabels(booking, locale);

  return (
    <BookShell
      embedded
      backHref={`/account/appointments/${id}/reschedule`}
      backLabel={t('common.back')}
      title={t('change.title')}
      description={t('change.desc')}
    >
      <ChangeFlow
        bookingId={booking.id}
        currentBranchId={booking.branchId}
        currentServiceId={booking.serviceId}
        currentPractitionerId={booking.practitionerOpenemrId}
        currentServiceName={labels.service ?? null}
        currentPractitionerName={labels.doctor ?? null}
        currentBranchName={labels.branch ?? null}
        branches={branches.map((b) => ({ id: b.id, name: locale === 'ar' ? b.nameAr ?? b.nameEn : b.nameEn }))}
      />
    </BookShell>
  );
}
