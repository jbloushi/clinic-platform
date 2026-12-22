import Link from 'next/link';
import { CalendarPlus } from 'lucide-react';
import { AppointmentCard } from '@/components/domain/appointment-card';
import { AppointmentActions } from '@/components/domain/appointment-actions';
import { EmptyState } from '@/components/domain/states';
import { Button } from '@/components/ui/button';
import { prisma } from '@/lib/db';
import { requirePatient } from '@/lib/auth/guards';
import { getDataProvider } from '@/lib/data';
import { cn } from '@/lib/utils';
import { getT } from '@/lib/i18n/server';
import { doctorFullName } from '@/lib/specialist-meta';
import { bookingChangeOptions, branchContact, CHANGEABLE_STATUSES } from '@/lib/booking/change-options';
import { changeNotice, formatDeadline } from '@/lib/booking/change-notice';
import { unpaidState } from '@/lib/booking/unpaid';
import { previewCancellationRefund } from '@/lib/payments/checkout';
import { formatPrice } from '@/lib/utils';
import type { AppointmentStatus, Practitioner } from '@/lib/data/types';

export const dynamic = 'force-dynamic';

type Tab = 'upcoming' | 'past';

/**
 * `BookingHold.status` is a free-form string column. Map it onto the domain
 * status union so the shared badge and card treatments apply, rather than
 * casting and hoping the strings line up.
 */
function toAppointmentStatus(value: string): AppointmentStatus {
  switch (value) {
    case 'held':
    case 'pending_approval':
    case 'pending_payment':
    case 'confirmed':
    case 'checked_in':
    case 'completed':
    case 'cancelled':
    case 'no_show':
      return value;
    // A hold whose window lapsed reads as cancelled to the patient — they no
    // longer have the slot, and "expired" isn't a state they chose.
    case 'expired':
      return 'cancelled';
    default:
      return 'draft';
  }
}

export default async function MyAppointmentsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const { t, locale } = await getT();
  const { tab: tabParam } = await searchParams;
  const tab: Tab = tabParam === 'past' ? 'past' : 'upcoming';

  const patient = await requirePatient();
  const dp = getDataProvider();

  const now = new Date();
  const bookings = await prisma.bookingHold.findMany({
    where: {
      patientIdentityId: patient.id,
      ...(tab === 'upcoming'
        ? { startAt: { gte: now }, status: { in: ['confirmed', 'held', 'pending_approval', 'pending_payment', 'checked_in'] } }
        : { OR: [{ startAt: { lt: now } }, { status: { in: ['cancelled', 'expired', 'completed', 'no_show'] } }] }),
    },
    orderBy: { startAt: tab === 'upcoming' ? 'asc' : 'desc' },
    take: 50,
  });

  const doctorIds = Array.from(new Set(bookings.map((b) => b.practitionerId)));
  const serviceIds = Array.from(new Set(bookings.map((b) => b.serviceId)));
  const [doctors, services] = await Promise.all([
    Promise.all(doctorIds.map((id) => dp.getPractitionerById(id).catch(() => null))),
    prisma.service.findMany({ where: { id: { in: serviceIds } } }),
  ]);

  const doctorMap = new Map<string, Practitioner>(
    doctors.filter((d): d is Practitioner => Boolean(d)).map((d) => [d.id, d]),
  );
  const serviceMap = new Map(services.map((s) => [s.id, s]));
  // The latest payment that was received for each visit, so a paid visit can link to its receipt.
  const receiptByVisit = new Map<string, string>();
  for (const p of await prisma.payment.findMany({
    where: { bookingHoldId: { in: bookings.map((b) => b.id) }, status: { in: ['succeeded', 'refunded'] } },
    orderBy: { createdAt: 'asc' },
    select: { id: true, bookingHoldId: true },
  })) {
    if (p.bookingHoldId) receiptByVisit.set(p.bookingHoldId, p.id);
  }
  const dependents = new Map(
    (
      await prisma.patientDependent.findMany({
        where: { ownerId: patient.id, id: { in: bookings.map((b) => b.dependentId).filter((v): v is string => Boolean(v)) } },
      })
    ).map((d) => [d.id, `${d.firstName} ${d.lastName}`]),
  );

  // What each upcoming visit still allows, worked out here so the card can say
  // so up front instead of refusing the patient after they've committed.
  const changeRules = new Map(
    await Promise.all(
      bookings
        // A reservation whose time has run out has nothing left to change or cancel.
        .filter((b) => b.startAt > now && CHANGEABLE_STATUSES.has(b.status) && unpaidState(b.status, b.holdExpiresAt, now) !== 'lapsed')
        .map(async (booking) => {
          const options = await bookingChangeOptions(booking, now);
          const closed = !options.cancel.allowed || !options.reschedule.allowed;
          const [contact, refundMinor] = await Promise.all([
            closed ? branchContact(booking.branchId, locale) : undefined,
            options.cancel.allowed ? previewCancellationRefund(booking) : null,
          ]);
          const refundNote =
            refundMinor === null
              ? t('rules.nothingPaid')
              : refundMinor > 0
                ? t('rules.refund', { amount: formatPrice(refundMinor, 'KWD', locale) })
                : t('rules.refundNone');
          return [booking.id, { options, contact, refundNote, notes: changeNotice(options, locale) }] as const;
        }),
    ),
  );

  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-editorial text-[22px] font-semibold">{t('visits.title')}</h1>
        <Button asChild size="sm" className="min-h-11 rounded-control">
          <Link href="/book/v2">
            <CalendarPlus className="h-4 w-4" />
            {t('visits.book')}
          </Link>
        </Button>
      </div>

      <nav className="mt-3.5 flex gap-6 border-b" aria-label={t('visits.history')}>
        <TabLink tab="upcoming" active={tab === 'upcoming'} label={t('visits.upcoming')} />
        <TabLink tab="past" active={tab === 'past'} label={t('visits.past')} />
      </nav>

      <div className="mt-4 space-y-3.5">
        {bookings.length === 0 ? (
          <div className="rounded-card border bg-surface">
            <EmptyState
              title={tab === 'upcoming' ? t('visits.noUpcoming') : t('visits.noPast')}
              description={
                tab === 'upcoming' ? t('visits.noUpcomingDesc') : t('visits.noPastDesc')
              }
              action={
                tab === 'upcoming' ? (
                  <Button asChild className="rounded-control">
                    <Link href="/doctors">{t('visits.findDoctor')}</Link>
                  </Button>
                ) : undefined
              }
            />
          </div>
        ) : (
          bookings.map((booking) => {
            const doctor = doctorMap.get(booking.practitionerId);
            const unpaid = booking.startAt > now ? unpaidState(booking.status, booking.holdExpiresAt, now) : null;
            // To the patient, "held" and "pending payment" are the same thing: waiting for them to pay.
            // A lapsed reservation reads as released, like any other that ran out.
            const status = unpaid === 'lapsed' ? 'cancelled' : booking.status === 'held' ? 'pending_payment' : toAppointmentStatus(booking.status);
            const rules = changeRules.get(booking.id);
            const feeMinor = booking.servicePriceSnapshot ?? 0;
            const payBy = formatDeadline(booking.holdExpiresAt, locale);
            // Review starts the payment and hands over to the gateway, so this keeps working once a real one is configured.
            const pay =
              unpaid === 'open'
                ? {
                    href: `/book/v2/review?holdId=${booking.id}`,
                    label:
                      feeMinor > 0
                        ? t('actions.payNow', { amount: formatPrice(feeMinor, 'KWD', locale), when: payBy })
                        : t('actions.confirmNow', { when: payBy }),
                  }
                : undefined;

            const receiptId = receiptByVisit.get(booking.id);

            return (
              <div key={booking.id}>
              <AppointmentCard
                start={booking.startAt.toISOString()}
                status={status}
                doctorName={doctor ? doctorFullName(doctor, locale) : undefined}
                doctorSpecialty={doctor?.specialty}
                doctorPhotoUrl={doctor?.photoUrl}
                forName={booking.dependentId ? dependents.get(booking.dependentId) : undefined}
                serviceName={(locale === 'ar' ? serviceMap.get(booking.serviceId)?.nameAr : null) ?? serviceMap.get(booking.serviceId)?.name}
                footer={
                  booking.status === 'pending_approval' ? (
                    // A request has nothing paid yet, so cancelling it is always free and has no cut-off.
                    <AppointmentActions
                      bookingId={booking.id}
                      canCancel
                      notes={[
                        booking.approvalDeadlineAt ? t('visits.requestWaiting', { when: formatDeadline(booking.approvalDeadlineAt, locale) }) : t('status.pending_approval'),
                        t('visits.requestNoCharge'),
                      ]}
                      refundNote={t('rules.nothingPaid')}
                    />
                  ) : rules ? (
                    <AppointmentActions
                      bookingId={booking.id}
                      rescheduleHref={rules.options.reschedule.allowed ? `/account/appointments/${booking.id}/reschedule` : undefined}
                      canCancel={rules.options.cancel.allowed}
                      notes={rules.notes}
                      refundNote={rules.refundNote}
                      contact={rules.contact}
                      pay={pay}
                    />
                  ) : unpaid === 'lapsed' ? (
                    <AppointmentActions
                      bookingId={booking.id}
                      canCancel={false}
                      notes={[t('actions.lapsed')]}
                      contact={{ label: t('actions.bookAgain'), href: '/book/v2' }}
                    />
                  ) : status === 'completed' ? (
                    // A finished visit is the natural place to continue a case,
                    // so the rebook carries the original forward rather than
                    // starting an unrelated appointment.
                    <Link
                      href={`/doctors/${booking.practitionerId}?serviceId=${booking.serviceId}&followUpFrom=${booking.id}#booking`}
                      className="flex min-h-[48px] items-center justify-center px-4 text-[13px] font-semibold text-primary hover:bg-tint-teal"
                    >
                      {t('visits.followUp')}
                    </Link>
                  ) : undefined
                }
              />
              {receiptId && (
                <Link href={`/receipt/${receiptId}`} className="mt-1 flex min-h-[44px] items-center justify-center text-[13px] font-semibold text-primary hover:underline">
                  {t('visits.receipt')}
                </Link>
              )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

function TabLink({ tab, active, label }: { tab: Tab; active: boolean; label: string }) {
  return (
    <Link
      href={`/account/appointments?tab=${tab}`}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'min-h-[44px] border-b-2 pb-3 pt-2 text-[14px] transition-colors',
        active
          ? 'border-primary font-semibold text-primary'
          : 'border-transparent font-medium text-muted-foreground hover:text-foreground',
      )}
    >
      {label}
    </Link>
  );
}
