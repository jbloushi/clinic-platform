import type { Locale } from '@/lib/i18n';
import { plural, translate } from '@/lib/i18n/translate';
import { humanDuration } from './policy-rules';

/**
 * Patient-facing text for a `policy_violation` API error, whichever endpoint
 * produced it (`details: ['too_soon:120']` from holds/reschedules, or
 * `reason` + `cutoffHours` from the cancel/reschedule route). Null when the
 * error isn't a policy one, so callers keep their own fallback.
 */
export function policyErrorMessage(
  data: {
  error?: string;
  details?: string[];
  reason?: string;
  cutoffHours?: number;
  maxReschedules?: number;
  },
  locale: Locale = 'en',
): string | null {
  if (data?.error !== 'policy_violation') return null;
  const [code, raw] = (data.details?.[0] ?? `${data.reason ?? ''}:${data.cutoffHours ?? data.maxReschedules ?? ''}`).split(':');
  const n = Number(raw);
  switch (code) {
    case 'too_soon':
      return translate(locale, 'policy.tooSoon', { d: humanDuration(n, locale) });
    case 'too_far':
      return translate(locale, 'policy.tooFar', { d: humanDuration(n * 1440, locale) });
    case 'past_cutoff':
      return translate(locale, 'policy.pastCutoff', { d: humanDuration(n * 60, locale) });
    case 'too_many_reschedules':
      return plural(locale, 'policy.tooManyReschedules', n);
    case 'already_started':
      return translate(locale, 'policy.alreadyStarted');
    default:
      return translate(locale, 'policy.notAllowed');
  }
}
