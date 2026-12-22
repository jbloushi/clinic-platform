import type { BookingHold } from '@prisma/client';
import { prisma } from './db';
import { env } from './env';
import { getDataProvider } from './data';
import { formatInClinic } from './clinic-time';
import { formatPrice } from './utils';
import { isMessagingEnabled, languageFor, sendPatientMessage, type Language } from './messaging';
import { deadlineToShow } from './booking/policy-rules';

/**
 * Booking notifications. Each takes a booking id and builds the message from
 * the booking's own snapshots, in the patient's language, so the website, the
 * cron jobs, payments and the WhatsApp bot all say the same thing.
 *
 * Fire-and-forget by design: a booking that succeeded must not be reported as
 * failed because a message didn't go out. Failures land in OutboundMessage
 * (/ops/messages) and the server log.
 */

/** "الأحد ٢٠ ديسمبر · ١١:٠٠ ص" / "Sun 20 Dec · 11:00 AM", in clinic time. */
export function formatWhen(instant: Date, lang: Language): string {
  const locale = lang === 'ar' ? 'ar-KW' : 'en-GB';
  const day = formatInClinic(instant, { weekday: 'long', day: 'numeric', month: 'long' }, locale);
  const time = formatInClinic(instant, { hour: 'numeric', minute: '2-digit', hour12: true }, lang === 'ar' ? 'ar-KW' : 'en-US');
  return `${day} · ${time}`;
}

export function formatAmount(amountMinor: number, lang: Language): string {
  return lang === 'ar' ? `${(amountMinor / 1000).toFixed(3)} د.ك` : formatPrice(amountMinor);
}

export function bookingReference(id: string): string {
  return `AJ-${id.slice(-4).toUpperCase()}`;
}

/** Public link to pay for a booking (the KNET checkout). */
export function paymentLink(holdId: string): string {
  return `${env.APP_PUBLIC_URL.replace(/\/$/, '')}/pay/${holdId}`;
}

type Context = {
  hold: BookingHold;
  mobile: string;
  lang: Language;
  patientName: string;
  doctorName: string;
  branchName: string;
  when: string;
};

async function contextFor(holdId: string): Promise<Context | null> {
  const hold = await prisma.bookingHold.findUnique({ where: { id: holdId } });
  if (!hold?.patientIdentityId) return null;
  const identity = await prisma.patientIdentity.findUnique({ where: { id: hold.patientIdentityId } });
  if (!identity?.mobile) return null;
  const lang = await languageFor(identity.mobile);
  const [doctor, branch] = await Promise.all([
    getDataProvider().getPractitionerById(hold.practitionerId).catch(() => null),
    hold.branchId ? prisma.branch.findUnique({ where: { id: hold.branchId } }) : Promise.resolve(null),
  ]);
  const doctorName = doctor
    ? lang === 'ar'
      ? `د. ${doctor.firstName} ${doctor.lastName}`
      : `${doctor.title} ${doctor.firstName} ${doctor.lastName}`.trim()
    : hold.practitionerNameSnapshot ?? (lang === 'ar' ? 'الطبيب' : 'your specialist');
  return {
    hold,
    mobile: identity.mobile,
    lang,
    patientName: identity.firstName || (lang === 'ar' ? 'عزيزي المراجع' : 'there'),
    doctorName,
    branchName: (lang === 'ar' ? branch?.nameAr : branch?.nameEn) ?? hold.branchNameSnapshot ?? (lang === 'ar' ? 'العيادة' : 'the clinic'),
    when: formatWhen(hold.startAt, lang),
  };
}

async function run(holdId: string, label: string, send: (ctx: Context) => Promise<unknown>): Promise<void> {
  if (!isMessagingEnabled()) return;
  try {
    const ctx = await contextFor(holdId);
    if (ctx) await send(ctx);
  } catch (error) {
    console.error(`[notify] ${label} for ${holdId} failed:`, error);
  }
}

export function notifyBookingConfirmed(holdId: string): Promise<void> {
  return run(holdId, 'booking confirmation', (c) =>
    sendPatientMessage({
      mobile: c.mobile,
      kind: 'booking_confirmed',
      language: c.lang,
      bookingId: holdId,
      contactName: c.patientName,
      params: { patientName: c.patientName, doctorName: c.doctorName, when: c.when, branchName: c.branchName, reference: bookingReference(holdId) },
    }),
  );
}

export function notifyAppointmentReminder(holdId: string): Promise<void> {
  return run(holdId, 'appointment reminder', (c) =>
    sendPatientMessage({
      mobile: c.mobile,
      kind: 'appointment_reminder',
      language: c.lang,
      bookingId: holdId,
      params: { patientName: c.patientName, doctorName: c.doctorName, when: c.when, branchName: c.branchName },
    }),
  );
}

export function notifyPaymentLink(holdId: string, deadline: Date): Promise<void> {
  return run(holdId, 'payment link', (c) =>
    sendPatientMessage({
      mobile: c.mobile,
      kind: 'payment_link',
      language: c.lang,
      bookingId: holdId,
      contactName: c.patientName,
      params: {
        patientName: c.patientName,
        doctorName: c.doctorName,
        when: c.when,
        branchName: c.branchName,
        amount: formatAmount(c.hold.servicePriceSnapshot ?? 0, c.lang),
        link: paymentLink(holdId),
        deadline: formatWhen(deadline, c.lang),
      },
    }),
  );
}

export function notifyPaymentReminder(holdId: string, deadline: Date): Promise<void> {
  return run(holdId, 'payment reminder', (c) =>
    sendPatientMessage({
      mobile: c.mobile,
      kind: 'payment_reminder',
      language: c.lang,
      bookingId: holdId,
      params: {
        patientName: c.patientName,
        amount: formatAmount(c.hold.servicePriceSnapshot ?? 0, c.lang),
        link: paymentLink(holdId),
        deadline: formatWhen(deadline, c.lang),
      },
    }),
  );
}

export function notifyBookingExpired(holdId: string): Promise<void> {
  return run(holdId, 'booking expired', (c) =>
    sendPatientMessage({
      mobile: c.mobile,
      kind: 'booking_expired',
      language: c.lang,
      bookingId: holdId,
      params: { patientName: c.patientName, doctorName: c.doctorName, when: c.when },
    }),
  );
}

export function notifyBookingCancelled(holdId: string, refundMinor: number): Promise<void> {
  return run(holdId, 'booking cancelled', (c) =>
    sendPatientMessage({
      mobile: c.mobile,
      kind: 'booking_cancelled',
      language: c.lang,
      bookingId: holdId,
      params: {
        patientName: c.patientName,
        doctorName: c.doctorName,
        when: c.when,
        refund:
          refundMinor > 0
            ? c.lang === 'ar'
              ? `بيرجع لك ${formatAmount(refundMinor, 'ar')} خلال ٥–٧ أيام عمل.`
              : `${formatAmount(refundMinor, 'en')} will be refunded within 5–7 working days.`
            : '',
      },
    }),
  );
}

// ---------------------------------------------------------------------------
// Approvals and clinic cancellations
// ---------------------------------------------------------------------------

/** Other times and doctors to offer, as message lines. Never throws: no offers just means a shorter message. */
async function offerLines(hold: BookingHold, lang: Language): Promise<string> {
  try {
    const { buildOffers, formatOffers } = await import('./booking/offers');
    return formatOffers(await buildOffers(hold), lang, formatWhen);
  } catch (error) {
    console.error(`[notify] could not build offers for ${hold.id}:`, error);
    return '';
  }
}

export function notifyApprovalRequested(holdId: string, deadline: Date): Promise<void> {
  return run(holdId, 'approval requested', (c) =>
    sendPatientMessage({
      mobile: c.mobile,
      kind: 'approval_requested',
      language: c.lang,
      bookingId: holdId,
      contactName: c.patientName,
      params: { patientName: c.patientName, doctorName: c.doctorName, when: c.when, deadline: formatWhen(deadlineToShow(deadline), c.lang) },
    }),
  );
}

export function notifyBookingApproved(holdId: string, deadline: Date): Promise<void> {
  return run(holdId, 'booking approved', (c) =>
    sendPatientMessage({
      mobile: c.mobile,
      kind: 'booking_approved',
      language: c.lang,
      bookingId: holdId,
      contactName: c.patientName,
      params: {
        patientName: c.patientName,
        doctorName: c.doctorName,
        when: c.when,
        branchName: c.branchName,
        amount: formatAmount(c.hold.servicePriceSnapshot ?? 0, c.lang),
        link: paymentLink(holdId),
        deadline: formatWhen(deadline, c.lang),
      },
    }),
  );
}

export function notifyBookingDeclined(holdId: string): Promise<void> {
  return run(holdId, 'booking declined', async (c) =>
    sendPatientMessage({
      mobile: c.mobile,
      kind: 'booking_declined',
      language: c.lang,
      bookingId: holdId,
      contactName: c.patientName,
      params: { patientName: c.patientName, doctorName: c.doctorName, when: c.when, options: await offerLines(c.hold, c.lang) },
    }),
  );
}

export function notifyApprovalLapsed(holdId: string): Promise<void> {
  return run(holdId, 'approval lapsed', async (c) =>
    sendPatientMessage({
      mobile: c.mobile,
      kind: 'approval_lapsed',
      language: c.lang,
      bookingId: holdId,
      contactName: c.patientName,
      params: { patientName: c.patientName, doctorName: c.doctorName, when: c.when, options: await offerLines(c.hold, c.lang) },
    }),
  );
}

export function notifyClinicCancelled(holdId: string, refundMinor: number): Promise<void> {
  return run(holdId, 'clinic cancelled', async (c) =>
    sendPatientMessage({
      mobile: c.mobile,
      kind: 'clinic_cancelled',
      language: c.lang,
      bookingId: holdId,
      contactName: c.patientName,
      params: {
        patientName: c.patientName,
        doctorName: c.doctorName,
        when: c.when,
        refund:
          refundMinor > 0
            ? c.lang === 'ar'
              ? `بيرجع لك المبلغ كامل (${formatAmount(refundMinor, 'ar')}) خلال ٥–٧ أيام عمل.`
              : `The full amount (${formatAmount(refundMinor, 'en')}) will be refunded within 5–7 working days.`
            : '',
        options: await offerLines(c.hold, c.lang),
      },
    }),
  );
}
