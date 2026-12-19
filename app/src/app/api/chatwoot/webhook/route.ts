import { createHmac, timingSafeEqual } from 'node:crypto';
import { after, NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { env } from '@/lib/env';
import { normalizeMobile, isValidMobile } from '@/lib/auth/mobile';
import { assistantEnabled, handleIncoming, whatsappSay } from '@/lib/assistant/engine';
import { unsupportedMedia } from '@/lib/assistant/replies';
import { detectLanguage } from '@/lib/assistant/text';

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
  if (!authorised(req, raw)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  if (!assistantEnabled()) return NextResponse.json({ ok: true, skipped: 'assistant_disabled' });

  let body: any;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }

  // Only a patient's new, non-private message.
  const type = body.message_type;
  if (body.event !== 'message_created' || (type !== 'incoming' && type !== 0) || body.private) return NextResponse.json({ ok: true, skipped: 'not_incoming_message' });

  const conversation = body.conversation;
  const conversationId = Number(conversation?.id);
  if (!conversationId) return NextResponse.json({ ok: true, skipped: 'no_conversation' });
  const inboxId = Number(conversation?.inbox_id ?? body.inbox?.id);
  if (env.CHATWOOT_WHATSAPP_INBOX_ID && inboxId && inboxId !== Number(env.CHATWOOT_WHATSAPP_INBOX_ID)) {
    return NextResponse.json({ ok: true, skipped: 'other_inbox' });
  }
  // A human agent owns it: the assistant stays out.
  if (conversation?.meta?.assignee) return NextResponse.json({ ok: true, skipped: 'assigned_to_agent' });

  const sender = conversation?.meta?.sender ?? body.sender ?? {};
  const rawNumber: string = sender.phone_number || String(sender.identifier ?? '').split('@')[0];
  const mobile = normalizeMobile(rawNumber || '');
  if (!isValidMobile(mobile)) return NextResponse.json({ ok: true, skipped: 'no_valid_number' });

  const text = String(body.content ?? '').trim();
  const messageId = Number(body.id) || undefined;
  const status: string | undefined = conversation?.status;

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
