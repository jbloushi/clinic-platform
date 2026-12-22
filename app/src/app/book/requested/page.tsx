import Link from 'next/link';
import { redirect } from 'next/navigation';
import { BookShell } from '@/components/domain/book-shell';
import { BookingSummary } from '@/components/domain/booking-summary';
import { getT } from '@/lib/i18n/server';
import { getSession } from '@/lib/auth/session';
import { prisma } from '@/lib/db';
import { holdLabels } from '@/lib/booking/hold-labels';
import { formatDeadline } from '@/lib/booking/change-notice';

export const dynamic = 'force-dynamic';

/**
 * Where a patient lands after sending a request that needs approval, and where they
 * can come back to see the answer: waiting, approved (pay now), declined, or lapsed.
 */
export default async function RequestedPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const { t, locale } = await getT();
  const { id } = await searchParams;
  const session = await getSession();
  const hold = id ? await prisma.bookingHold.findUnique({ where: { id } }) : null;
  if (!hold || !session.patient || hold.patientIdentityId !== session.patient.id || !hold.approvalState) redirect('/account/appointments');
  if (hold.status === 'confirmed') redirect(`/book/confirmed?id=${hold.id}`);
  if (hold.approvalState === 'required') redirect(`/book/v2/review?holdId=${hold.id}`);

  const labels = await holdLabels(hold, locale);
  const state = hold.approvalState; // requested | approved | declined | lapsed
  const tone =
    state === 'requested' || state === 'approved' ? 'border-tint-gold-border bg-tint-gold text-accent-foreground' : 'border-[#EBCFCB] bg-[#F7E5E3] text-[#8A2E24]';

  return (
    <BookShell backHref="/account/appointments" backLabel={t('requested.myVisits')} title={state === 'requested' ? t('requested.title') : state === 'approved' ? t('requested.titleApproved') : t('requested.titleClosed')}>
      <BookingSummary
        doctorName={labels.doctor}
        doctorSpecialty={labels.specialty}
        doctorPhotoUrl={labels.photoUrl}
        start={hold.startAt.toISOString()}
        branchName={labels.branch}
        serviceName={labels.service}
        className="mb-5"
      />
      <div role="status" className={`rounded-control border p-4 text-[13.5px] leading-relaxed ${tone}`}>
        <p className="font-semibold">
          {state === 'requested' && t('requested.waiting')}
          {state === 'approved' && t('requested.approved')}
          {state === 'declined' && t('requested.declined')}
          {state === 'lapsed' && t('requested.lapsed')}
        </p>
        {state === 'requested' && hold.approvalDeadlineAt && (
          <>
            <p className="mt-1.5">{t('requested.hear', { when: formatDeadline(hold.approvalDeadlineAt, locale) })}</p>
            <p className="mt-1.5">{t('requested.keep')}</p>
          </>
        )}
      </div>
      <div className="mt-6 flex flex-col gap-2.5">
        {state === 'approved' && (
          <Link href={`/book/v2/review?holdId=${hold.id}`} className="flex min-h-[48px] items-center justify-center rounded-[13px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground">
            {t('requested.payNow')}
          </Link>
        )}
        {(state === 'declined' || state === 'lapsed') && (
          <Link href="/book/v2" className="flex min-h-[48px] items-center justify-center rounded-[13px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground">
            {t('requested.chooseAnother')}
          </Link>
        )}
        <Link href="/account/appointments" className="flex min-h-[48px] items-center justify-center rounded-[13px] border px-5 text-[14px] font-semibold text-primary hover:bg-muted">
          {t('requested.myVisits')}
        </Link>
      </div>
    </BookShell>
  );
}
