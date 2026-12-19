/**
 * Patient-facing wording for OTP API errors. Client-safe (no server imports),
 * shared by the login form and the booking details form so both say the same
 * thing for the same situation.
 */
export function otpErrorMessage(data: { error?: string; retryAfterSec?: number; attemptsLeft?: number }, stage: 'request' | 'verify'): string {
  switch (data.error) {
    case 'invalid_mobile':
      return 'Please enter a valid mobile number, for example 5000 1234.';
    case 'cooldown':
      return `Please wait ${data.retryAfterSec ?? 60} seconds before asking for another code.`;
    case 'too_many_requests':
      return 'Too many codes were requested. Please try again in an hour or call the clinic.';
    case 'otp_delivery_failed':
      return 'We could not send the code to WhatsApp just now. Please try again in a moment.';
    case 'invalid_code':
      return data.attemptsLeft
        ? `That code is not right. ${data.attemptsLeft} ${data.attemptsLeft === 1 ? 'try' : 'tries'} left.`
        : 'That code is not right.';
    case 'locked':
      return 'Too many wrong tries. Please request a new code.';
    case 'no_active_code':
      return 'That code has expired. Please request a new one.';
    default:
      return stage === 'request'
        ? 'We could not send the verification code. Please try again.'
        : 'We could not verify the code. Please try again.';
  }
}
