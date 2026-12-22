import { holdLabels } from '@/lib/booking/hold-labels';
import { redirect } from 'next/navigation';
import { BookShell } from '@/components/domain/book-shell';
import { getT } from '@/lib/i18n/server';
import { BookingSummary } from '@/components/domain/booking-summary';
import { CheckoutSummary } from '@/components/domain/checkout-summary';
import { getSession } from '@/lib/auth/session';
import { prisma } from '@/lib/db';
import { ReviewActions } from './review-actions';
import { ApprovalRequest } from './approval-request';
import { changeOptions, describePolicy, policyForHold } from '@/lib/booking/policy';
import { commitWarning } from '@/lib/booking/change-notice';

export const dynamic = 'force-dynamic';

export default async function BookV2ReviewPage({
  searchParams,
}: {
  searchParams: Promise<{ holdId?: string; branch?: string }>;
}) {
  const { t, locale } = await getT();
  const { holdId, branch } = await searchParams;
  if (!holdId) redirect('/book/v2');

  const session = await getSession();
  const hold = await prisma.bookingHold.findUnique({ where: { id: holdId } });
  if (!hold) redirect('/book/v2');
  if (hold.status === 'confirmed') redirect(`/book/confirmed?id=${hold.id}`);
  // A request already sent waits on its own page.
  if (hold.status === 'pending_approval' && hold.patientIdentityId === session.patient?.id) redirect(`/book/requested?id=${hold.id}`);
  if (!hold.patientIdentityId || hold.patientIdentityId !== session.patient?.id) {
    // Identity isn't attached yet (or belongs to someone else) — send back
    // through the details step rather than exposing this hold.
    const query = new URLSearchParams({ holdId: hold.id });
    if (branch) query.set('branch', branch);
    redirect(`/book/v2/details?${query}`);
  }
  if (hold.status !== 'held' && hold.status !== 'pending_payment' && hold.status !== 'finalization_failed') {
    redirect('/book/v2');
  }
  if (hold.holdExpiresAt < new Date() && hold.status !== 'finalization_failed') {
    redirect(`/book/v2?branch=${branch ?? ''}`);
  }

  const settings = await prisma.assignmentSettings.findUnique({ where: { id: 'singleton' } });
  const revealDoctor = settings?.showDoctorNameBeforePayment ?? true;
  const showDoctor = revealDoctor || hold.assignmentMode !== 'AUTO';
  const feeMinor = hold.servicePriceSnapshot ?? 0;
  const policy = await policyForHold(hold);
  const labels = await holdLabels(hold, locale);
  const dependent = hold.dependentId
    ? await prisma.patientDependent.findFirst({ where: { id: hold.dependentId, ownerId: session.patient!.id } })
    : null;

  return (
    <BookShell step={3} backHref={`/book/v2/details?holdId=${hold.id}`} title={t('book.review.title')}>
      <BookingSummary
        doctorName={showDoctor ? labels.doctor : undefined}
        doctorSpecialty={showDoctor ? labels.specialty : undefined}
        doctorPhotoUrl={showDoctor ? labels.photoUrl : undefined}
        start={hold.startAt.toISOString()}
        branchName={labels.branch}
        serviceName={labels.service}
        forName={dependent ? `${dependent.firstName} ${dependent.lastName}` : undefined}
        className="mb-5"
      />
      {hold.approvalState === 'required' ? null : (
        <CheckoutSummary
          lines={[{ label: labels.service ?? t('review.defaultLine'), amountMinor: feeMinor }]}
          totalMinor={feeMinor}
          className="mb-5"
        />
      )}
      {hold.approvalState === 'required' ? (
        <ApprovalRequest holdId={hold.id} />
      ) : (
      <ReviewActions
        holdId={hold.id}
        feeMinor={feeMinor}
        retry={hold.status === 'finalization_failed'}
        allowPayLater={policy.allowPayAtClinic || !policy.paymentRequired}
        policyLines={describePolicy(policy, locale)}
        commitWarnings={commitWarning(changeOptions(policy, hold.startAt, 0), locale)}
      />
      )}
    </BookShell>
  );
}
