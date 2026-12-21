import { CLINIC_TIME_ZONE, addDays, clinicTodayKey } from '@/lib/clinic-time';
import { notFound, redirect } from 'next/navigation';
import { BookShell } from '@/components/domain/book-shell';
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

const CHANGEABLE = new Set(['held', 'pending_payment', 'confirmed']);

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
  if (!CHANGEABLE.has(booking.status) || booking.startAt.getTime() <= Date.now()) {
    redirect('/account/appointments');
  }

  const dp = getDataProvider();
  const [doctor, service] = await Promise.all([
    dp.getPractitionerById(booking.practitionerOpenemrId).catch(() => null),
    getBookableService(booking.serviceId),
  ]);

  const from = clinicTodayKey();
  const windowEnd = addDays(from, 13);
  const slots = await dp
    .getAvailableSlots(booking.practitionerOpenemrId, from, windowEnd, service?.durationMinutes, {
      // Same branch as the original visit — a reschedule moves the time, not
      // the location, so offering times from another site would be wrong.
      branchId: booking.branchId ?? undefined,
    })
    .catch(() => []);

  const doctorName = doctor ? doctorFullName(doctor, locale) : t('resched.yourSpecialist');
  const currently = `${booking.startAt.toLocaleDateString(intlLocale(locale), { timeZone: CLINIC_TIME_ZONE,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  })} · ${formatTime(booking.startAt.toISOString(), locale)}`;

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

