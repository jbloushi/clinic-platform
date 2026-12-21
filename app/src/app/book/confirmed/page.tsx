import { CLINIC_TIME_ZONE } from '@/lib/clinic-time';
import { getT } from '@/lib/i18n/server';
import { intlLocale } from '@/lib/i18n';
import { doctorFullName, specialtyLabel } from '@/lib/specialist-meta';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth/session';
import { bookingChangeOptions, branchContact, CHANGEABLE_STATUSES } from '@/lib/booking/change-options';
import { changeNotice } from '@/lib/booking/change-notice';
import { CalendarPlus, Check, IdCard, LifeBuoy } from 'lucide-react';
import { DoctorAvatar } from '@/components/domain/avatar';
import { PatientMobileNav } from '@/components/domain/patient-mobile-nav';
import { prisma } from '@/lib/db';
import { getDataProvider } from '@/lib/data';
import { formatTime } from '@/lib/utils';

export const dynamic = 'force-dynamic';

export default async function ConfirmedPage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string }>;
}) {
  const { t, locale } = await getT();
  const { id } = await searchParams;
  if (!id) redirect('/doctors');
  const booking = await prisma.bookingHold.findUnique({ where: { id } });
  if (!booking) redirect('/doctors');

  const [doctor, service] = await Promise.all([
    getDataProvider().getPractitionerById(booking.practitionerOpenemrId).catch(() => null),
    prisma.service.findUnique({ where: { id: booking.serviceId } }),
  ]);

  const changeable = CHANGEABLE_STATUSES.has(booking.status) && booking.startAt > new Date();
  const options = changeable ? await bookingChangeOptions(booking) : null;
  const closed = options ? !options.cancel.allowed || !options.reschedule.allowed : false;
  const contact = closed ? await branchContact(booking.branchId, locale) : null;

  // This page opens from a link without signing in, so a family member's name is only shown to the account that booked for them.
  const viewer = (await getSession()).patient;
  const dependent =
    booking.dependentId && viewer && viewer.id === booking.patientIdentityId
      ? await prisma.patientDependent.findUnique({ where: { id: booking.dependentId } })
      : null;
  const awaitingPayment = booking.status === 'pending_payment' || booking.status === 'held';
  const reference = `AJ-${booking.id.slice(-4).toUpperCase()}`;
  const when = booking.startAt.toLocaleDateString(intlLocale(locale), { timeZone: CLINIC_TIME_ZONE,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });

  return (
    <div className="has-mobile-nav brand-gradient flex min-h-screen flex-col">
      <main className="flex flex-1 flex-col items-center justify-center px-6 pb-5 pt-14 text-center text-surface-soft">
        <div className="success-pop flex h-[88px] w-[88px] items-center justify-center rounded-full border-[1.5px] border-accent bg-white/10">
          <span className="accent-gradient flex h-[60px] w-[60px] items-center justify-center rounded-full text-primary-dark">
            <Check className="h-8 w-8" strokeWidth={3} aria-hidden />
          </span>
        </div>
        <h1 className="mt-6 font-editorial text-[28px] font-semibold">
          {awaitingPayment ? t('confirmed.reservedTitle') : t('confirmed.bookedTitle')}
        </h1>
        <p className="mt-2 max-w-[32ch] text-[14px] leading-relaxed text-surface-soft/80">
          {awaitingPayment ? t('confirmed.reservedBody') : t('confirmed.bookedBody')}
        </p>
      </main>

      <div className="rounded-t-[26px] bg-background px-5 pb-9 pt-6 md:px-8">
        <div className="mx-auto max-w-md">
          <div className="rounded-card border bg-surface p-[18px]">
            <div className="flex items-center gap-3.5 border-b border-muted pb-4">
              <DoctorAvatar
                name={doctor ? doctorFullName(doctor, locale) : t('confirmed.specialist')}
                specialty={doctor ? specialtyLabel(doctor.specialty, locale) : undefined}
                photoUrl={doctor?.photoUrl}
                size={48}
              />
              <div className="min-w-0">
                <p className="truncate text-[14px] font-semibold">
                  {doctor ? doctorFullName(doctor, locale) : t('confirmed.anySpecialist')}
                </p>
                {doctor?.specialty && (
                  <p className="mt-0.5 truncate text-[12px] text-muted-foreground">
                    {specialtyLabel(doctor.specialty, locale)}
                  </p>
                )}
              </div>
            </div>

            {dependent && (
              <p className="pt-3 text-[13px] font-semibold">{t('visit.for', { name: `${dependent.firstName} ${dependent.lastName}` })}</p>
            )}
            <dl className="flex gap-3 pt-4">
              <Detail label={t('confirmed.dateTime')} value={`${when} · ${formatTime(booking.startAt.toISOString(), locale).replace(/\s/g, '\u00A0')}`} />
              <Detail label={t('confirmed.service')} value={(locale === 'ar' ? service?.nameAr : null) ?? service?.name ?? '—'} />
              <Detail label={t('confirmed.ref')} value={reference} />
            </dl>
          </div>

          <div className="mt-4 flex gap-2.5">
            <a
              href={`/api/bookings/${booking.id}/calendar`}
              className="press-scale flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-control border bg-surface px-3 text-[13px] font-semibold text-primary hover:bg-tint-teal"
            >
              <CalendarPlus className="h-4 w-4 shrink-0" aria-hidden />
              {t('confirmed.addCalendar')}
            </a>
            <Link
              href="/account/appointments"
              className="press-scale flex min-h-[48px] flex-1 items-center justify-center rounded-control bg-primary px-3 text-[13px] font-semibold text-primary-foreground hover:bg-primary/90"
            >
              {t('confirmed.view')}
            </Link>
          </div>

          <p className="mt-4 flex gap-2.5 rounded-control border border-tint-gold-border bg-tint-gold p-3.5 text-[12.5px] leading-relaxed text-accent-foreground">
            <IdCard className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <span>
              <b>{t('confirmed.before')}</b> {t('confirmed.beforeBody')}
            </span>
          </p>

          {options && (
            <div className="mt-3.5 space-y-1 text-center text-[12.5px] leading-relaxed text-foreground/80">
              {changeNotice(options, locale).map((line) => (
                <p key={line}>{line}</p>
              ))}
            </div>
          )}

          <p className="mt-3.5 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-center text-[12.5px] text-muted-foreground">
            <LifeBuoy className="h-4 w-4 shrink-0" aria-hidden />
            {t('confirmed.change')}{' '}
            {options?.reschedule.allowed && (
              <>
                <Link
                  href={`/account/appointments/${booking.id}/reschedule`}
                  className="font-semibold text-primary hover:underline"
                >
                  {t('confirmed.reschedule')}
                </Link>
                <span aria-hidden>·</span>
              </>
            )}
            {contact && (
              <>
                <Link href={contact.href} className="font-semibold text-primary hover:underline">
                  {contact.label}
                </Link>
                <span aria-hidden>·</span>
              </>
            )}
            <Link href="/account/appointments" className="font-semibold text-primary hover:underline">
              {t('confirmed.manage')}
            </Link>
          </p>
        </div>
      </div>

      <PatientMobileNav />
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 flex-1">
      <dt className="text-[11px] text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 break-words text-[13.5px] font-semibold leading-snug">{value}</dd>
    </div>
  );
}
