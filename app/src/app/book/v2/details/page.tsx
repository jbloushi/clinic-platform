import { holdLabels } from '@/lib/booking/hold-labels';
import { redirect } from 'next/navigation';
import { BookShell } from '@/components/domain/book-shell';
import { getT } from '@/lib/i18n/server';
import { BookingSummary } from '@/components/domain/booking-summary';
import { prisma } from '@/lib/db';
import { getSession } from '@/lib/auth/session';
import { missingNameParts } from '@/lib/patient/names';
import { DetailsForm } from './details-form';
import { SignedInDetails } from './signed-in-details';

export const dynamic = 'force-dynamic';

export default async function BookV2DetailsPage({
  searchParams,
}: {
  searchParams: Promise<{ holdId?: string; branch?: string }>;
}) {
  const { t, locale } = await getT();
  const { holdId, branch } = await searchParams;
  if (!holdId) redirect('/book/v2');

  const hold = await prisma.bookingHold.findUnique({ where: { id: holdId } });
  if (!hold) redirect('/book/v2');
  if (hold.status === 'confirmed') redirect(`/book/confirmed?id=${hold.id}`);
  if (hold.status !== 'held' && hold.status !== 'pending_payment') redirect('/book/v2');
  if (hold.holdExpiresAt < new Date()) redirect(`/book/v2?branch=${branch ?? ''}`);

  const settings = await prisma.assignmentSettings.findUnique({ where: { id: 'singleton' } });
  const revealDoctor = settings?.showDoctorNameBeforePayment ?? true;
  const showDoctor = revealDoctor || hold.assignmentMode !== 'AUTO';
  const labels = await holdLabels(hold, locale);

  // Already signed in (and the time isn't someone else's): the booking is theirs,
  // so skip the form and the code. Anything else gets the normal form.
  const session = await getSession();
  const mine = session.patient && (!hold.patientIdentityId || hold.patientIdentityId === session.patient.id);
  const identity = mine
    ? await prisma.patientIdentity.findUnique({
        where: { id: session.patient!.id },
        select: { firstName: true, lastName: true, mobile: true, civilIdLast4: true },
      })
    : null;

  const forPerson =
    identity && hold.dependentId
      ? await prisma.patientDependent.findFirst({
          where: { id: hold.dependentId, ownerId: session.patient!.id },
          select: { firstName: true, lastName: true },
        })
      : null;

  return (
    <BookShell step={2} backHref="/book/v2" backLabel={t('book.startOver')} title={t('book.details.title')}>
      <BookingSummary
        doctorName={showDoctor ? labels.doctor : undefined}
        doctorSpecialty={showDoctor ? labels.specialty : undefined}
        doctorPhotoUrl={showDoctor ? labels.photoUrl : undefined}
        start={hold.startAt.toISOString()}
        branchName={labels.branch}
        serviceName={labels.service}
        className="mb-5"
      />
      {identity ? (
        <SignedInDetails
          holdId={hold.id}
          branchSlug={branch}
          name={[identity.firstName, identity.lastName].filter(Boolean).join(' ') || null}
          mobileLast4={identity.mobile.replace(/\D/g, '').slice(-4)}
          missing={missingNameParts(identity)}
          askCivilId={!identity.civilIdLast4}
          initialReason={hold.patientIdentityId === session.patient!.id ? hold.reason ?? '' : ''}
          initialFor={forPerson}
          canSwitch={hold.status === 'held'}
        />
      ) : (
        <DetailsForm holdId={hold.id} branchSlug={branch} />
      )}
    </BookShell>
  );
}
