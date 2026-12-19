import { humanDuration } from './policy-rules';

/**
 * Patient-facing text for a `policy_violation` API error, whichever endpoint
 * produced it (`details: ['too_soon:120']` from holds/reschedules, or
 * `reason` + `cutoffHours` from the cancel/reschedule route). Null when the
 * error isn't a policy one, so callers keep their own fallback.
 */
export function policyErrorMessage(data: {
  error?: string;
  details?: string[];
  reason?: string;
  cutoffHours?: number;
  maxReschedules?: number;
}): string | null {
  if (data?.error !== 'policy_violation') return null;
  const [code, raw] = (data.details?.[0] ?? `${data.reason ?? ''}:${data.cutoffHours ?? data.maxReschedules ?? ''}`).split(':');
  const n = Number(raw);
  switch (code) {
    case 'too_soon':
      return `Appointments must be booked at least ${humanDuration(n)} ahead. Please choose a later time.`;
    case 'too_far':
      return `Appointments can be booked up to ${humanDuration(n * 1440)} ahead. Please choose an earlier date.`;
    case 'past_cutoff':
      return `Changes are only possible up to ${humanDuration(n * 60)} before the visit. Please call the clinic.`;
    case 'too_many_reschedules':
      return `This appointment has already been moved ${n} ${n === 1 ? 'time' : 'times'}, the most allowed. Please call the clinic.`;
    case 'already_started':
      return 'This visit has already started — please call the clinic.';
    default:
      return 'This change is not allowed by the clinic booking policy. Please call the clinic.';
  }
}
