import { logPrivateNote } from './chatwoot';
import { sendOtp } from './whatsapp';

/**
 * The single outbound path for patient messages. Callers say *what* to send;
 * this module decides *how* (transport selection lands here with the Chatwoot
 * channel). OTP delivery throws so the caller can revoke the code; every other
 * notification is fire-and-forget in lib/notify.ts.
 */
export async function sendOtpMessage(mobile: string, code: string): Promise<void> {
  await sendOtp(mobile, code);
  // Never include the code in the agent-visible note.
  void logPrivateNote(mobile, 'System sent a WhatsApp login code (valid 10 minutes).');
}
