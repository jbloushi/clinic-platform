import { clinicDayKey, clinicDayRange, clinicMinutesOfDay } from '@/lib/clinic-time';
/**
 * Booking policy — pure rules, no database. Shared by the server (enforcement)
 * and the ops UI (labels, preview), so it must stay free of server imports.
 *
 * A policy is resolved field by field: the most specific row that sets a field
 * wins (SERVICE → DEPARTMENT → BRANCH → CLINIC), and anything nobody sets falls
 * back to DEFAULT_POLICY. Overrides therefore only state what differs.
 */

export type PolicyRules = {
  minLeadMinutes: number;
  maxAdvanceDays: number;
  paymentRequired: boolean;
  allowPayAtClinic: boolean;
  paymentDeadlineMinutes: number;
  paymentDeadlineBeforeVisitMinutes: number;
  paymentReminderMinutes: number[];
  cancelCutoffHours: number;
  rescheduleCutoffHours: number;
  maxReschedules: number;
  refundOnTimePercent: number;
  refundLatePercent: number;
  appointmentReminderHours: number;
  /** Requests that need approval are answered by the end of the clinic day (true), or within `approvalHours`. */
  approvalEndOfDay: boolean;
  approvalHours: number;
};

export type PolicyField = keyof PolicyRules;
export type PolicyScope = 'CLINIC' | 'BRANCH' | 'DEPARTMENT' | 'SERVICE';
export type PolicySource = PolicyScope | 'DEFAULT';
export type PolicyRow = { scope: PolicyScope; active?: boolean } & { [K in PolicyField]?: PolicyRules[K] | null | unknown };
export type EffectivePolicy = PolicyRules & { sources: Record<PolicyField, PolicySource> };

/** The defaults agreed for the Kuwait prototype; the CLINIC row normally overrides all of them. */
export const DEFAULT_POLICY: PolicyRules = {
  minLeadMinutes: 120,
  maxAdvanceDays: 60,
  paymentRequired: true,
  allowPayAtClinic: false,
  paymentDeadlineMinutes: 120,
  paymentDeadlineBeforeVisitMinutes: 60,
  paymentReminderMinutes: [30, 90],
  cancelCutoffHours: 24,
  rescheduleCutoffHours: 24,
  maxReschedules: 2,
  refundOnTimePercent: 100,
  refundLatePercent: 0,
  appointmentReminderHours: 24,
  approvalEndOfDay: true,
  approvalHours: 24,
};

/** Field metadata for the ops editor: one place for labels, units and limits. */
export const POLICY_FIELDS: {
  key: PolicyField;
  group: 'Booking window' | 'Payment' | 'Approvals' | 'Changes & refunds' | 'Reminders';
  label: string;
  help: string;
  kind: 'minutes' | 'hours' | 'days' | 'count' | 'percent' | 'boolean' | 'minutesList';
  min?: number;
  max?: number;
}[] = [
  { key: 'minLeadMinutes', group: 'Booking window', label: 'Earliest booking', help: 'How soon before the visit a patient can still book.', kind: 'minutes', min: 0, max: 7 * 24 * 60 },
  { key: 'maxAdvanceDays', group: 'Booking window', label: 'Furthest booking', help: 'How far ahead patients can book.', kind: 'days', min: 1, max: 365 },
  { key: 'paymentRequired', group: 'Payment', label: 'Payment required to confirm', help: 'If on, the appointment is only confirmed once paid.', kind: 'boolean' },
  { key: 'allowPayAtClinic', group: 'Payment', label: 'Allow pay at the clinic', help: 'Offer "pay at reception" instead of paying online.', kind: 'boolean' },
  { key: 'paymentDeadlineMinutes', group: 'Payment', label: 'Pay within', help: 'Unpaid bookings are released after this long.', kind: 'minutes', min: 5, max: 7 * 24 * 60 },
  { key: 'paymentDeadlineBeforeVisitMinutes', group: 'Payment', label: '…and at the latest before the visit', help: 'Payment must also arrive at least this long before the visit.', kind: 'minutes', min: 0, max: 7 * 24 * 60 },
  { key: 'paymentReminderMinutes', group: 'Payment', label: 'Payment reminders', help: 'Minutes after booking to remind unpaid patients, e.g. 30, 90.', kind: 'minutesList', min: 1, max: 7 * 24 * 60 },
  { key: 'approvalEndOfDay', group: 'Approvals', label: 'Answer requests by the end of the day', help: 'For services that need approval: a request must be answered by midnight (clinic time) on the day it was made, and never later than shortly before the visit. Turn off to use a number of hours instead.', kind: 'boolean' },
  { key: 'approvalHours', group: 'Approvals', label: '…or answer within', help: 'Used only when the end-of-day rule above is off.', kind: 'hours', min: 1, max: 7 * 24 },
  { key: 'cancelCutoffHours', group: 'Changes & refunds', label: 'Cancel allowed until', help: 'Patients can cancel themselves up to this long before the visit.', kind: 'hours', min: 0, max: 30 * 24 },
  { key: 'rescheduleCutoffHours', group: 'Changes & refunds', label: 'Reschedule allowed until', help: 'Patients can move the visit up to this long before it.', kind: 'hours', min: 0, max: 30 * 24 },
  { key: 'maxReschedules', group: 'Changes & refunds', label: 'Reschedules per booking', help: 'How many times one booking can be moved.', kind: 'count', min: 0, max: 10 },
  { key: 'refundOnTimePercent', group: 'Changes & refunds', label: 'Refund if cancelled in time', help: 'Share of the amount paid that is refunded.', kind: 'percent', min: 0, max: 100 },
  { key: 'refundLatePercent', group: 'Changes & refunds', label: 'Refund if late or no-show', help: 'Refund for a cancellation after the cutoff or a missed visit.', kind: 'percent', min: 0, max: 100 },
  { key: 'appointmentReminderHours', group: 'Reminders', label: 'Appointment reminder', help: 'Hours before the visit to send a WhatsApp reminder. 0 turns it off.', kind: 'hours', min: 0, max: 7 * 24 },
];

const SPECIFICITY: PolicyScope[] = ['SERVICE', 'DEPARTMENT', 'BRANCH', 'CLINIC'];

function coerce<K extends PolicyField>(key: K, value: unknown): PolicyRules[K] | undefined {
  if (value === null || value === undefined) return undefined;
  const def = DEFAULT_POLICY[key];
  if (Array.isArray(def)) {
    if (!Array.isArray(value)) return undefined;
    const list = value.map(Number).filter((n) => Number.isFinite(n) && n > 0);
    return [...new Set(list)].sort((a, b) => a - b) as PolicyRules[K];
  }
  if (typeof def === 'boolean') return (typeof value === 'boolean' ? value : undefined) as PolicyRules[K] | undefined;
  const n = Number(value);
  return (Number.isFinite(n) ? Math.round(n) : undefined) as PolicyRules[K] | undefined;
}

/** Merge rows (any order) into the effective policy, recording where each value came from. */
export function mergePolicies(rows: PolicyRow[]): EffectivePolicy {
  const active = rows.filter((r) => r.active !== false);
  const ordered = SPECIFICITY.flatMap((scope) => active.filter((r) => r.scope === scope));
  const result = { ...DEFAULT_POLICY, sources: {} as Record<PolicyField, PolicySource> };
  for (const key of Object.keys(DEFAULT_POLICY) as PolicyField[]) {
    result.sources[key] = 'DEFAULT';
    for (const row of ordered) {
      const v = coerce(key, row[key]);
      if (v !== undefined) {
        (result as any)[key] = v;
        result.sources[key] = row.scope;
        break;
      }
    }
  }
  return result;
}

export type WindowCheck = { ok: true } | { ok: false; reason: 'too_soon'; minLeadMinutes: number } | { ok: false; reason: 'too_far'; maxAdvanceDays: number };

export function checkBookingWindow(p: PolicyRules, startAt: Date, now = new Date()): WindowCheck {
  const ahead = startAt.getTime() - now.getTime();
  if (ahead < p.minLeadMinutes * 60_000) return { ok: false, reason: 'too_soon', minLeadMinutes: p.minLeadMinutes };
  if (ahead > p.maxAdvanceDays * 86_400_000) return { ok: false, reason: 'too_far', maxAdvanceDays: p.maxAdvanceDays };
  return { ok: true };
}

/** Whether a slot may be shown at all under this policy. */
export function slotWithinWindow(p: PolicyRules, startIso: string, now = new Date()): boolean {
  return checkBookingWindow(p, new Date(startIso), now).ok;
}

/**
 * When an unpaid booking is released: `paymentDeadlineMinutes` after it was
 * made, but never later than `paymentDeadlineBeforeVisitMinutes` before the
 * visit. Null when payment isn't required.
 */
export function paymentDeadline(p: PolicyRules, bookedAt: Date, startAt: Date): Date | null {
  if (!p.paymentRequired) return null;
  const afterBooking = bookedAt.getTime() + p.paymentDeadlineMinutes * 60_000;
  const beforeVisit = startAt.getTime() - p.paymentDeadlineBeforeVisitMinutes * 60_000;
  // A very late booking would otherwise get a deadline already in the past.
  return new Date(Math.max(Math.min(afterBooking, beforeVisit), bookedAt.getTime() + 5 * 60_000));
}

/**
 * When an unanswered approval request lapses and its slot is released: the end of the clinic
 * day it was made (or `approvalHours` later), but never later than the payment-before-visit
 * margin (at least 30 minutes) before the visit, so there is still time to pay once approved.
 * Null when there is less than 15 minutes left to answer, so the request should not be taken.
 */
export function approvalDeadline(p: PolicyRules, requestedAt: Date, startAt: Date): Date | null {
  const base = p.approvalEndOfDay ? clinicDayRange(clinicDayKey(requestedAt)).end : new Date(requestedAt.getTime() + p.approvalHours * 3_600_000);
  const latest = new Date(startAt.getTime() - Math.max(p.paymentDeadlineBeforeVisitMinutes, 30) * 60_000);
  const deadline = new Date(Math.min(base.getTime(), latest.getTime()));
  return deadline.getTime() - requestedAt.getTime() >= 15 * 60_000 ? deadline : null;
}

/**
 * How to show a deadline to people. A deadline at clinic midnight means the end of the day
 * before, and "12:00 AM on Wednesday" reads like the start of Wednesday, so it is shown as
 * 11:59 PM on the day that actually ends.
 */
export function deadlineToShow(deadline: Date): Date {
  return clinicMinutesOfDay(deadline) === 0 ? new Date(deadline.getTime() - 60_000) : deadline;
}

/** Reminder instants for an unpaid booking that fall before its deadline. */
export function paymentReminderTimes(p: PolicyRules, bookedAt: Date, deadline: Date): { offsetMinutes: number; at: Date }[] {
  return p.paymentReminderMinutes
    .map((m) => ({ offsetMinutes: m, at: new Date(bookedAt.getTime() + m * 60_000) }))
    .filter((r) => r.at < deadline);
}

export type ChangeTerms =
  | { allowed: true; refundPercent: number }
  | { allowed: false; reason: 'past_cutoff'; cutoffHours: number }
  | { allowed: false; reason: 'too_many_reschedules'; maxReschedules: number }
  | { allowed: false; reason: 'already_started' };

export function cancellationTerms(p: PolicyRules, startAt: Date, now = new Date()): ChangeTerms {
  const ahead = startAt.getTime() - now.getTime();
  if (ahead <= 0) return { allowed: false, reason: 'already_started' };
  if (ahead < p.cancelCutoffHours * 3_600_000) return { allowed: false, reason: 'past_cutoff', cutoffHours: p.cancelCutoffHours };
  return { allowed: true, refundPercent: p.refundOnTimePercent };
}

export function rescheduleTerms(p: PolicyRules, startAt: Date, reschedulesSoFar: number, now = new Date()): ChangeTerms {
  const ahead = startAt.getTime() - now.getTime();
  if (ahead <= 0) return { allowed: false, reason: 'already_started' };
  if (ahead < p.rescheduleCutoffHours * 3_600_000) return { allowed: false, reason: 'past_cutoff', cutoffHours: p.rescheduleCutoffHours };
  if (reschedulesSoFar >= p.maxReschedules) return { allowed: false, reason: 'too_many_reschedules', maxReschedules: p.maxReschedules };
  return { allowed: true, refundPercent: 100 };
}

/** What a patient may still do online with a booking, and until when. */
export type ChangeOptions = {
  cancel: ChangeTerms;
  reschedule: ChangeTerms;
  cancelUntil: Date;
  rescheduleUntil: Date;
};

/** Both change rules at once, so a screen can state them before the patient tries. */
export function changeOptions(p: PolicyRules, startAt: Date, reschedulesSoFar: number, now = new Date()): ChangeOptions {
  return {
    cancel: cancellationTerms(p, startAt, now),
    reschedule: rescheduleTerms(p, startAt, reschedulesSoFar, now),
    cancelUntil: new Date(startAt.getTime() - p.cancelCutoffHours * 3_600_000),
    rescheduleUntil: new Date(startAt.getTime() - p.rescheduleCutoffHours * 3_600_000),
  };
}

/** Arabic readers see Arabic-Indic digits and ٪ everywhere else on the site, so the rules do the same. */
function arabicDigits(text: string): string {
  return text.replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]).replace(/%/g, '٪');
}

/** "2 hours", "90 minutes", "1 day" */
export function humanDuration(minutes: number, lang: 'en' | 'ar' = 'en'): string {
  if (lang === 'ar') {
    if (minutes % 1440 === 0) return arCount(minutes / 1440, 'يوم', 'يومين', 'أيام');
    if (minutes % 60 === 0) return arCount(minutes / 60, 'ساعة', 'ساعتين', 'ساعات');
    return arCount(minutes, 'دقيقة', 'دقيقتين', 'دقايق');
  }
  const unit = (n: number, s: string) => `${n} ${s}${n === 1 ? '' : 's'}`;
  if (minutes % 1440 === 0) return unit(minutes / 1440, 'day');
  if (minutes % 60 === 0) return unit(minutes / 60, 'hour');
  return unit(minutes, 'minute');
}

function arCount(n: number, one: string, two: string, many: string): string {
  if (n === 1) return one;
  if (n === 2) return two;
  return n <= 10 ? `${n} ${many}` : `${n} ${one}`;
}

/** Short patient-facing summary, in English or Kuwaiti-friendly Arabic. */
export function describePolicy(p: PolicyRules, lang: 'en' | 'ar' = 'en'): string[] {
  const lines: string[] = [];
  if (lang === 'ar') {
    if (p.paymentRequired) {
      lines.push(`لازم الدفع خلال ${humanDuration(p.paymentDeadlineMinutes, 'ar')} عشان يتأكد الموعد، وإلا ينلغى الحجز تلقائياً.`);
    }
    if (p.allowPayAtClinic) lines.push('تقدر تدفع في العيادة.');
    if (p.cancelCutoffHours === p.rescheduleCutoffHours) {
      lines.push(`تقدر تلغي أو تغيّر الموعد لين قبل ${humanDuration(p.cancelCutoffHours * 60, 'ar')} من الموعد.`);
    } else {
      lines.push(`تقدر تلغي الموعد لين قبل ${humanDuration(p.cancelCutoffHours * 60, 'ar')} من الموعد.`);
      lines.push(`وتقدر تغيّر وقته لين قبل ${humanDuration(p.rescheduleCutoffHours * 60, 'ar')} من الموعد.`);
    }
    if (p.refundOnTimePercent > 0) lines.push(`إذا ألغيت في الوقت، ترجع لك ${p.refundOnTimePercent}% من المبلغ.`);
    lines.push(p.refundLatePercent > 0 ? `الإلغاء المتأخر أو عدم الحضور: يرجع ${p.refundLatePercent}% بس.` : 'الإلغاء المتأخر أو عدم الحضور ما له استرجاع.');
    return lines.map(arabicDigits);
  }
  if (p.paymentRequired) {
    lines.push(`Payment is required within ${humanDuration(p.paymentDeadlineMinutes)} to confirm; unpaid bookings are released.`);
  }
  if (p.allowPayAtClinic) lines.push('You can also pay at the clinic.');
  if (p.cancelCutoffHours === p.rescheduleCutoffHours) {
    lines.push(`Free cancellation or rescheduling until ${humanDuration(p.cancelCutoffHours * 60)} before your visit.`);
  } else {
    lines.push(`Free cancellation until ${humanDuration(p.cancelCutoffHours * 60)} before your visit.`);
    lines.push(`Free rescheduling until ${humanDuration(p.rescheduleCutoffHours * 60)} before your visit.`);
  }
  if (p.refundOnTimePercent > 0 && p.refundOnTimePercent < 100) lines.push(`On-time cancellations are refunded ${p.refundOnTimePercent}%.`);
  lines.push(p.refundLatePercent > 0 ? `Late cancellations and no-shows are refunded ${p.refundLatePercent}%.` : 'Late cancellations and no-shows are not refunded.');
  return lines;
}

/**
 * Which unpaid-booking reminder (if any) to send now. Reminders are minutes
 * after the booking was made; only the latest one already due is sent, so a
 * job that was down doesn't fire a burst of catch-up messages. Nothing is sent
 * once the deadline has passed or for an offset already sent.
 */
export function duePaymentReminder(
  p: PolicyRules,
  bookedAt: Date,
  deadline: Date,
  alreadySent: number[],
  now = new Date(),
): number | null {
  if (now >= deadline) return null;
  const due = paymentReminderTimes(p, bookedAt, deadline)
    .filter((r) => r.at <= now)
    .map((r) => r.offsetMinutes);
  const latest = due.length ? Math.max(...due) : null;
  return latest !== null && !alreadySent.includes(latest) ? latest : null;
}

/** Refund for a booking being cancelled: the on-time or late share of what was paid. */
export function refundAmountMinor(p: PolicyRules, paidMinor: number, onTime: boolean): number {
  const percent = onTime ? p.refundOnTimePercent : p.refundLatePercent;
  return Math.round((paidMinor * Math.min(100, Math.max(0, percent))) / 100);
}
