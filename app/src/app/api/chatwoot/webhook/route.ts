import { createHmac, timingSafeEqual } from 'node:crypto';
import { after, NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { env } from '@/lib/env';
import { normalizeMobile, isValidMobile } from '@/lib/auth/mobile';
import { assistantEnabled, handleIncoming, whatsappSay } from '@/lib/assistant/engine';
import { unsupportedMedia } from '@/lib/assistant/replies';
import { detectLanguage } from '@/lib/assistant/text';
import { activate, activationEnabled, deactivate, isActive, parseActivationCommand } from '@/lib/assistant/activation';

/**
 * Chatwoot → assistant. Point a Chatwoot webhook (Settings → Integrations →
 * Webhooks, event "Message created") or an agent bot's outgoing URL at
 *   {APP_PUBLIC_URL}/api/chatwoot/webhook?token=<CHATWOOT_BOT_WEBHOOK_SECRET>
 * Signed webhooks (X-Chatwoot-Signature) are accepted too.
 *
 * The reply to Chatwoot is immediate; the assistant works after the response so
 * Chatwoot never times out and retries. Messages are ignored when they aren't
 * from the patient, when the conversation belongs to a human agent, or when
 * it's on another inbox.
 */

/**
 * Every early exit says why, in the server log (pm2 logs). The answer to Chatwoot is still a plain
 * 200 so it doesn't retry, which used to make a silent bot impossible to diagnose. Message text and
 * phone numbers are never logged.
 */
function skip(reason: string, details: Record<string, unknown> = {}) {
  console.log('[chatwoot-webhook] skipped:', reason, JSON.stringify(details));
  return NextResponse.json({ ok: true, skipped: reason });
}

const safeEqual = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

function authorised(req: NextRequest, raw: string): boolean {
  const secret = env.CHATWOOT_BOT_WEBHOOK_SECRET;
  if (!secret) return false;
  const token = new URL(req.url).searchParams.get('token');
  if (token && safeEqual(token, secret)) return true;
  const signature = req.headers.get('x-chatwoot-signature');
  const timestamp = req.headers.get('x-chatwoot-timestamp');
  if (signature && timestamp) {
    const expected = `sha256=${createHmac('sha256', secret).update(`${timestamp}.${raw}`).digest('hex')}`;
    return safeEqual(signature, expected);
  }
  return false;
}

export async function POST(req: NextRequest) {
  if (!env.CHATWOOT_BOT_WEBHOOK_SECRET) return NextResponse.json({ error: 'webhook_not_configured' }, { status: 503 });
  const raw = await req.text();
  if (!authorised(req, raw)) {
    console.warn('[chatwoot-webhook] rejected: token or signature does not match CHATWOOT_BOT_WEBHOOK_SECRET');
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  if (!assistantEnabled()) return skip('assistant_disabled');

  let body: any;
  try {
    body = JSON.parse(raw);
  } catch {
    console.warn('[chatwoot-webhook] rejected: body is not JSON');
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }

  // Only a patient's new, non-private message.
  const type = body.message_type;
  if (body.event !== 'message_created' || (type !== 'incoming' && type !== 0) || body.private) {
    return skip('not_incoming_message', { event: body.event, messageType: type, private: !!body.private });
  }

  const conversation = body.conversation;
  const conversationId = Number(conversation?.id);
  if (!conversationId) return skip('no_conversation');
  const inboxId = Number(conversation?.inbox_id ?? body.inbox?.id);
  if (env.CHATWOOT_WHATSAPP_INBOX_ID && inboxId && inboxId !== Number(env.CHATWOOT_WHATSAPP_INBOX_ID)) {
    return skip('other_inbox', { conversationId, inboxId, expectedInbox: Number(env.CHATWOOT_WHATSAPP_INBOX_ID) });
  }
  const sender = conversation?.meta?.sender ?? body.sender ?? {};
  const rawNumber: string = sender.phone_number || String(sender.identifier ?? '').split('@')[0];
  const mobile = normalizeMobile(rawNumber || '');
  if (!isValidMobile(mobile)) {
    return skip('no_valid_number', { conversationId, hasPhoneNumber: !!sender.phone_number, hasIdentifier: !!sender.identifier });
  }

  let text = String(body.content ?? '').trim();
  const messageId = Number(body.id) || undefined;
  const key = `cw:${conversationId}`;

  if (activationEnabled()) {
    // Opt-in mode (a personal number, a demo): silent until someone sends the activation phrase.
    const phrase = env.ASSISTANT_ACTIVATION_PHRASE.trim();
    const command = parseActivationCommand(text, phrase, env.ASSISTANT_STOP_PHRASE);
    if (command.kind === 'stop') {
      await deactivate(key);
      after(async () => {
        await whatsappSay(mobile, conversationId)(
          'تم إيقاف المساعد. اكتب ' + phrase + ' لتشغيله من جديد.\nThe assistant is off. Send ' + phrase + ' to turn it on again.',
        ).catch((error) => console.error('[chatwoot-webhook] stop notice failed:', error));
      });
      console.log('[chatwoot-webhook] assistant switched off', JSON.stringify({ conversationId }));
      return NextResponse.json({ ok: true, assistant: 'stopped' });
    }
    if (command.kind === 'start') {
      await activate(key);
      console.log('[chatwoot-webhook] assistant switched on', JSON.stringify({ conversationId }));
      text = command.rest || (/^[\x20-\x7e]+$/.test(phrase) ? 'hello' : 'مرحبا');
    } else if (!(await isActive(key))) {
      return skip('not_activated', { conversationId });
    }
    // Someone asked for the assistant in this conversation, so an assigned agent doesn't block it.
  } else if (conversation?.meta?.assignee) {
    // A human agent owns it: the assistant stays out.
    return skip('assigned_to_agent', { conversationId, status: conversation?.status, assigneeId: conversation.meta.assignee.id });
  }

  const status: string | undefined = conversation?.status;

  console.log('[chatwoot-webhook] handling', JSON.stringify({ conversationId, status, messageId, hasText: !!text }));
  after(async () => {
    try {
      // Chatwoot sets a conversation back to "pending" when staff hand it back to the bot.
      if (status === 'pending') {
        await prisma.assistantSession.updateMany({ where: { key: `cw:${conversationId}`, handedOver: true }, data: { handedOver: false, handedOverAt: null } });
      }
      const say = whatsappSay(mobile, conversationId);
      if (!text) {
        const hasAttachment = Array.isArray(body.attachments) && body.attachments.length > 0;
        if (hasAttachment) {
          const row = await prisma.assistantSession.findUnique({ where: { key: `cw:${conversationId}` } });
          if (!row?.handedOver) await say(unsupportedMedia(detectLanguage('', row?.language === 'en' ? 'en' : 'ar')));
        }
        return;
      }
      await handleIncoming({ key: `cw:${conversationId}`, mobile, text, say, chatwootConversationId: conversationId, messageId, contactName: sender.name });
    } catch (error) {
      console.error('[chatwoot-webhook] processing failed:', error);
    }
  });

  return NextResponse.json({ ok: true });
}
