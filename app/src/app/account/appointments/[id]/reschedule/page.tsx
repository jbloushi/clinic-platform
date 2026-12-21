import { CLINIC_TIME_ZONE, addDays, clinicTodayKey } from '@/lib/clinic-time';
import { notFound, redirect } from 'next/navigation';
import { BookShell } from '@/components/domain/book-shell';
import { ChangeClosed } from '@/components/domain/change-closed';
import { bookingChangeOptions, branchContact, CHANGEABLE_STATUSES } from '@/lib/booking/change-options';
import { rescheduleClosedReason } from '@/lib/booking/change-notice';
import { prisma } from '@/lib/db';
import { requirePatient } from '@/lib/auth/guards';
import { getDataProvider } from '@/lib/data';
import { getBookableService } from '@/lib/data/service-catalog';
import { formatTime } from '@/lib/utils';
import { RescheduleFlow } from './reschedule-flow';
import { getT } from '@/lib/i18n/server';
import { intlLocale } from '@/lib/i18n';
import { doctorFullName } from '@/lib/specialist-meta';

export const dynamic = 'force-dynamic';

/**
 * Move an existing booking to a new time with the same specialist.
 *
 * The doctor is fixed here on purpose — changing who you see is a different
 * decision from changing when, and it starts a fresh booking rather than
 * editing this one.
 */
export default async function ReschedulePage({ params }: { params: Promise<{ id: string }> }) {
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

  const dp = getDataProvider();
  const [doctor, service] = await Promise.all([
    dp.getPractitionerById(booking.practitionerOpenemrId).catch(() => null),
    getBookableService(booking.serviceId),
  ]);

  const doctorName = doctor ? doctorFullName(doctor, locale) : t('resched.yourSpecialist');
  const currently = `${booking.startAt.toLocaleDateString(intlLocale(locale), { timeZone: CLINIC_TIME_ZONE,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  })} · ${formatTime(booking.startAt.toISOString(), locale)}`;

  // Say so before showing times the patient could pick but not keep.
  const closedReason = rescheduleClosedReason(await bookingChangeOptions(booking), locale);
  if (closedReason) {
    return (
      <BookShell
        embedded
        backHref="/account/appointments"
        backLabel={t('resched.back')}
        title={t('resched.closedTitle')}
        description={t('resched.closedDesc', { current: currently, doctor: doctorName })}
      >
        <ChangeClosed reason={closedReason} contact={await branchContact(booking.branchId, locale)} />
      </BookShell>
    );
  }

  const from = clinicTodayKey();
  const windowEnd = addDays(from, 13);
  const slots = await dp
    .getAvailableSlots(booking.practitionerOpenemrId, from, windowEnd, service?.durationMinutes, {
      // Same branch as the original visit — a reschedule moves the time, not
      // the location, so offering times from another site would be wrong.
      branchId: booking.branchId ?? undefined,
      // So a service's own booking window applies here as it does to a new booking.
      serviceId: booking.serviceId,
    })
    .catch(() => []);

  return (
    <BookShell
      embedded
      backHref="/account/appointments"
      backLabel={t('resched.back')}
      title={t('resched.title')}
      description={t('resched.desc', { current: currently, doctor: doctorName })}
    >
      <RescheduleFlow
        bookingId={booking.id}
        doctorName={doctorName}
        serviceName={(locale === 'ar' ? service?.nameAr : null) ?? service?.name}
        slots={slots.filter((slot) => slot.available)}
        currentStart={booking.startAt.toISOString()}
      />
    </BookShell>
  );
}

