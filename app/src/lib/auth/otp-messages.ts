import type { Locale } from '@/lib/i18n';
import { plural, translate } from '@/lib/i18n/translate';

/**
 * Patient-facing wording for OTP API errors. Client-safe (no server imports),
 * shared by the login form and the booking details form so both say the same
 * thing for the same situation.
 */
export function otpErrorMessage(
  data: { error?: string; retryAfterSec?: number; attemptsLeft?: number },
  stage: 'request' | 'verify',
  locale: Locale = 'en',
): string {
  switch (data.error) {
    case 'invalid_mobile':
      return translate(locale, 'otp.invalidMobile');
    case 'cooldown':
      return translate(locale, 'otp.cooldown', { s: data.retryAfterSec ?? 60 });
    case 'too_many_requests':
      return translate(locale, 'otp.tooMany');
    case 'otp_delivery_failed':
      return translate(locale, 'otp.deliveryFailed');
    case 'invalid_code':
      return data.attemptsLeft ? plural(locale, 'otp.wrongCodeTries', data.attemptsLeft) : translate(locale, 'otp.wrongCode');
    case 'locked':
      return translate(locale, 'otp.locked');
    case 'no_active_code':
      return translate(locale, 'otp.expired');
    default:
      return translate(locale, stage === 'request' ? 'otp.sendFailed' : 'otp.verifyFailed');
  }
}
