import { intlLocale, type Locale } from '@/lib/i18n';
import { translate } from '@/lib/i18n/translate';
import { formatInClinic } from '@/lib/clinic-time';
import { formatTime } from '@/lib/utils';
import { humanDuration, type ChangeOptions, type ChangeTerms } from './policy-rules';
import { deadlineToShow } from './policy-rules';

/**
 * Patient-facing wording for what can still be changed online. Pure, so every
 * screen that states the rules (visits, reschedule, review, pay, confirmation)
 * says the same thing the server will enforce.
 */

/** "Mon, Dec 21 · 9:00 AM" in clinic time. */
export function formatDeadline(raw: Date, locale: Locale): string {
  const at = deadlineToShow(raw);
  const day = formatInClinic(at, { weekday: 'short', day: 'numeric', month: 'short' }, intlLocale(locale));
  return `${day} · ${formatTime(at.toISOString(), locale)}`;
}

function cutoff(hours: number, locale: Locale): string {
  const text = humanDuration(hours * 60, locale);
  // humanDuration writes Western digits; the rest of the site uses Arabic-Indic.
  return locale === 'ar' ? text.replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]) : text;
}

function pastCutoff(terms: ChangeTerms): number | null {
  return !terms.allowed && terms.reason === 'past_cutoff' ? terms.cutoffHours : null;
}

/** Why the visit's time can't be changed online, or null when it can. */
export function rescheduleClosedReason(o: ChangeOptions, locale: Locale): string | null {
  const terms = o.reschedule;
  if (terms.allowed) return null;
  if (terms.reason === 'already_started') return translate(locale, 'policy.alreadyStarted');
  if (terms.reason === 'too_many_reschedules') return translate(locale, 'rules.movedTooOften');
  return translate(locale, 'rules.rescheduleClosed', { d: cutoff(terms.cutoffHours, locale) });
}

function cancelClosedReason(o: ChangeOptions, locale: Locale): string | null {
  const terms = o.cancel;
  if (terms.allowed) return null;
  if (terms.reason === 'past_cutoff') return translate(locale, 'rules.cancelClosed', { d: cutoff(terms.cutoffHours, locale) });
  return translate(locale, 'policy.alreadyStarted');
}

/** One or two short sentences: the deadline for what is open, the reason for what isn't. */
export function changeNotice(o: ChangeOptions, locale: Locale): string[] {
  if (o.cancel.allowed && o.reschedule.allowed && o.cancelUntil.getTime() === o.rescheduleUntil.getTime()) {
    return [translate(locale, 'rules.bothUntil', { when: formatDeadline(o.cancelUntil, locale) })];
  }
  const closedAt = pastCutoff(o.cancel);
  if (closedAt !== null && closedAt === pastCutoff(o.reschedule)) {
    return [translate(locale, 'rules.bothClosed', { d: cutoff(closedAt, locale) })];
  }
  const lines = [
    rescheduleClosedReason(o, locale) ?? translate(locale, 'rules.rescheduleUntil', { when: formatDeadline(o.rescheduleUntil, locale) }),
    cancelClosedReason(o, locale) ?? translate(locale, 'rules.cancelUntil', { when: formatDeadline(o.cancelUntil, locale) }),
  ];
  return [...new Set(lines)];
}

/**
 * Warning for a booking that isn't paid for yet: the visit is already inside a
 * cutoff, so paying commits to it. Empty when everything stays open.
 */
export function commitWarning(o: ChangeOptions, locale: Locale): string[] {
  const cancel = pastCutoff(o.cancel);
  const reschedule = pastCutoff(o.reschedule);
  if (cancel !== null && cancel === reschedule) return [translate(locale, 'rules.commitBoth', { d: cutoff(cancel, locale) })];
  return [
    ...(reschedule !== null ? [translate(locale, 'rules.commitReschedule', { d: cutoff(reschedule, locale) })] : []),
    ...(cancel !== null ? [translate(locale, 'rules.commitCancel', { d: cutoff(cancel, locale) })] : []),
  ];
}
