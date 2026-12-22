import { prisma } from './db';
import { env } from './env';
import { ensureConversation, isChatwootConfigured, postMessage, type TemplateParams } from './chatwoot';
import { isWhatsAppConfigured, sendTemplateMessage } from './whatsapp';
import { renderMessage, type Language, type MessageKind, type MessageParams } from './messaging/catalog';

export type { Language, MessageKind, MessageParams } from './messaging/catalog';

/**
 * The single outbound path for patient messages. Callers say *what* to send;
 * MESSAGING_TRANSPORT decides *how*:
 *  - mock:     nothing leaves the server; the message is logged for /ops/messages.
 *  - chatwoot: posted into the patient's Chatwoot conversation (text, or an
 *              approved template when CHATWOOT_MESSAGE_MODE=template).
 *  - meta:     WhatsApp Cloud API directly (templates only).
 * Every attempt is written to OutboundMessage, so staff can see what a patient
 * was told and whether it went out.
 */

const TEMPLATE_ENV: Record<MessageKind, () => string> = {
  otp: () => env.CHATWOOT_TEMPLATE_OTP || env.CHATWOOT_OTP_TEMPLATE_NAME,
  booking_confirmed: () => env.CHATWOOT_TEMPLATE_BOOKING_CONFIRMED,
  appointment_reminder: () => env.CHATWOOT_TEMPLATE_APPOINTMENT_REMINDER,
  payment_link: () => env.CHATWOOT_TEMPLATE_PAYMENT_LINK,
  payment_reminder: () => env.CHATWOOT_TEMPLATE_PAYMENT_REMINDER,
  booking_expired: () => env.CHATWOOT_TEMPLATE_BOOKING_EXPIRED,
  booking_cancelled: () => env.CHATWOOT_TEMPLATE_BOOKING_CANCELLED,
  // Replies inside an open conversation (the patient just wrote to us) don't need templates.
  approval_requested: () => env.CHATWOOT_TEMPLATE_APPROVAL_REQUESTED,
  booking_approved: () => env.CHATWOOT_TEMPLATE_BOOKING_APPROVED,
  booking_declined: () => env.CHATWOOT_TEMPLATE_BOOKING_DECLINED,
  approval_lapsed: () => env.CHATWOOT_TEMPLATE_APPROVAL_LAPSED,
  clinic_cancelled: () => env.CHATWOOT_TEMPLATE_CLINIC_CANCELLED,
  staff_alert: () => env.CHATWOOT_TEMPLATE_STAFF_ALERT,
  handover: () => '',
  bot_reply: () => '',
  test: () => '',
};

/** Messages that only make sense as a reply inside an open conversation. */
const CONVERSATIONAL: MessageKind[] = ['handover', 'bot_reply'];

export function messagingTransport(): 'mock' | 'chatwoot' | 'meta' {
  return env.MESSAGING_TRANSPORT;
}

/** Whether automatic notifications should be produced at all (mock counts: they're logged). */
export function isMessagingEnabled(): boolean {
  const t = env.MESSAGING_TRANSPORT;
  return t === 'mock' || (t === 'chatwoot' && isChatwootConfigured()) || (t === 'meta' && isWhatsAppConfigured());
}

/** Human-readable transport status for /ops and /api/health. Never includes secrets. */
export function messagingStatus(): { transport: string; ready: boolean; detail: string } {
  const t = env.MESSAGING_TRANSPORT;
  if (t === 'mock') return { transport: t, ready: true, detail: 'mock — nothing is sent; messages are listed in /ops/messages' };
  if (t === 'chatwoot') {
    return isChatwootConfigured()
      ? { transport: t, ready: true, detail: `chatwoot inbox ${env.CHATWOOT_WHATSAPP_INBOX_ID}, ${env.CHATWOOT_MESSAGE_MODE} messages` }
      : { transport: t, ready: false, detail: 'chatwoot selected but CHATWOOT_BASE_URL / ACCOUNT_ID / API_TOKEN / WHATSAPP_INBOX_ID missing' };
  }
  return isWhatsAppConfigured()
    ? { transport: t, ready: true, detail: 'WhatsApp Cloud API direct (templates)' }
    : { transport: t, ready: false, detail: 'meta selected but WHATSAPP_PHONE_NUMBER_ID / ACCESS_TOKEN missing' };
}

export async function languageFor(mobile: string): Promise<Language> {
  const identity = await prisma.patientIdentity.findUnique({ where: { mobile }, select: { preferredLanguage: true } }).catch(() => null);
  return identity?.preferredLanguage === 'en' ? 'en' : 'ar';
}

export type SendInput<K extends MessageKind> = {
  mobile: string;
  kind: K;
  params: MessageParams[K];
  language?: Language;
  bookingId?: string;
  /** Contact name for a Chatwoot contact created on first message. */
  contactName?: string;
  /** Reply on this conversation instead of looking one up (bot replies). */
  conversationId?: number;
};

export type SendResult = { ok: true; conversationId?: number } | { ok: false; error: string };

export async function sendPatientMessage<K extends MessageKind>(input: SendInput<K>): Promise<SendResult> {
  const language = input.language ?? (await languageFor(input.mobile));
  const { text, templateParams } = renderMessage(input.kind, input.params, language);
  const transport = env.MESSAGING_TRANSPORT;

  let result: SendResult;
  try {
    if (transport === 'mock') {
      console.info(`[messaging:mock] ${input.kind} → ${input.mobile}\n${text}`);
      result = { ok: true };
    } else if (transport === 'chatwoot') {
      if (!isChatwootConfigured()) throw new Error('Chatwoot is not configured (CHATWOOT_BASE_URL / ACCOUNT_ID / API_TOKEN / WHATSAPP_INBOX_ID).');
      const conversationId = input.conversationId ?? (await ensureConversation(input.mobile, input.contactName)).conversationId;
      let template: TemplateParams | undefined;
      if (env.CHATWOOT_MESSAGE_MODE === 'template' && !CONVERSATIONAL.includes(input.kind) && input.kind !== 'test') {
        const name = TEMPLATE_ENV[input.kind]();
        if (!name) throw new Error(`No WhatsApp template configured for "${input.kind}" (CHATWOOT_MESSAGE_MODE=template).`);
        template = {
          name,
          category: 'UTILITY',
          language: env.CHATWOOT_TEMPLATE_LANG,
          processed_params: { body: Object.fromEntries(templateParams.map((v, i) => [String(i + 1), v])) },
        };
      }
      await postMessage(conversationId, text, template);
      result = { ok: true, conversationId };
    } else {
      const name = TEMPLATE_ENV[input.kind]();
      if (!name) throw new Error(`No WhatsApp template configured for "${input.kind}".`);
      await sendTemplateMessage(input.mobile, name, templateParams);
      result = { ok: true };
    }
  } catch (error: any) {
    result = { ok: false, error: error?.message ?? String(error) };
  }

  await prisma.outboundMessage
    .create({
      data: {
        mobile: input.mobile,
        kind: input.kind,
        language,
        // A real login code is never kept readable; in mock mode it's the demo code.
        body: input.kind === 'otp' && transport !== 'mock' ? text.replace(/\d{6}/g, '••••••') : text,
        transport,
        status: !result.ok ? 'failed' : transport === 'mock' ? 'mocked' : 'sent',
        error: result.ok ? null : result.error,
        bookingId: input.bookingId,
        chatwootConversationId: result.ok ? result.conversationId : undefined,
      },
    })
    .catch((e: unknown) => console.error('[messaging] could not record message:', e));

  if (!result.ok) console.error(`[messaging] ${input.kind} to ${input.mobile} failed: ${result.error}`);
  return result;
}

/** Login code. Throws on failure so the caller can revoke the code. */
export async function sendOtpMessage(mobile: string, code: string): Promise<void> {
  const result = await sendPatientMessage({ mobile, kind: 'otp', params: { code } });
  if (!result.ok) throw new Error(result.error);
}
