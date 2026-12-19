import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The Chatwoot transport against a fake Chatwoot: checks the exact requests
 * we send (paths, bodies, template_params) without a live server.
 */

const recorded: { method: string; path: string; body: any }[] = [];
const outbox: any[] = [];

vi.mock('@/lib/db', () => ({
  prisma: {
    outboundMessage: { create: vi.fn(async ({ data }: any) => outbox.push(data)) },
    patientIdentity: { findUnique: vi.fn(async () => ({ preferredLanguage: 'ar' })) },
  },
}));

function fakeChatwoot() {
  return vi.fn(async (url: string, init: any) => {
    const path = new URL(url).pathname + new URL(url).search;
    const body = init?.body ? JSON.parse(init.body) : undefined;
    recorded.push({ method: init?.method ?? 'GET', path, body });
    const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200, headers: { 'content-type': 'application/json' } });
    if (path.startsWith('/api/v1/accounts/7/contacts/search')) return json({ payload: [{ id: 42, phone_number: '+96550001234' }] });
    if (path === '/api/v1/accounts/7/contacts/42/conversations') return json({ payload: [{ id: 900, inbox_id: 3, status: 'resolved' }] });
    if (path === '/api/v1/accounts/7/contacts/42') return json({ payload: { id: 42, contact_inboxes: [{ source_id: 'src-1', inbox: { id: 3 } }] } });
    if (path === '/api/v1/accounts/7/conversations') return json({ id: 901 });
    if (path === '/api/v1/accounts/7/conversations/901/messages') return json({ id: 1 });
    return new Response('not found', { status: 404 });
  });
}

async function load(mode: 'text' | 'template') {
  vi.resetModules();
  vi.stubEnv('MESSAGING_TRANSPORT', 'chatwoot');
  vi.stubEnv('CHATWOOT_BASE_URL', 'https://cw.example');
  vi.stubEnv('CHATWOOT_ACCOUNT_ID', '7');
  vi.stubEnv('CHATWOOT_API_TOKEN', 'tok');
  vi.stubEnv('CHATWOOT_WHATSAPP_INBOX_ID', '3');
  vi.stubEnv('CHATWOOT_MESSAGE_MODE', mode);
  vi.stubEnv('CHATWOOT_TEMPLATE_LANG', 'ar');
  vi.stubEnv('CHATWOOT_TEMPLATE_BOOKING_CONFIRMED', 'booking_confirmed_v1');
  return import('./messaging');
}

beforeEach(() => {
  recorded.length = 0;
  outbox.length = 0;
  vi.stubGlobal('fetch', fakeChatwoot());
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const params = { patientName: 'فاطمة', doctorName: 'د. عمر حداد', when: 'الاثنين', branchName: 'حولي', reference: 'AJ-1234' };

describe('Chatwoot transport', () => {
  it('opens a new conversation (old one resolved) and posts plain text for Evolution', async () => {
    const { sendPatientMessage } = await load('text');
    const result = await sendPatientMessage({ mobile: '+96550001234', kind: 'booking_confirmed', params });

    expect(result).toEqual({ ok: true, conversationId: 901 });
    const create = recorded.find((r) => r.path === '/api/v1/accounts/7/conversations');
    expect(create?.body).toEqual({ source_id: 'src-1', inbox_id: 3, contact_id: 42, status: 'pending' });
    const msg = recorded.find((r) => r.path.endsWith('/conversations/901/messages'));
    expect(msg?.body).toMatchObject({ message_type: 'outgoing', private: false, content_type: 'text' });
    expect(msg?.body.content).toContain('تم تأكيد موعدك');
    expect(msg?.body.template_params).toBeUndefined();
    expect(outbox[0]).toMatchObject({ kind: 'booking_confirmed', status: 'sent', transport: 'chatwoot', language: 'ar' });
  });

  it('attaches template_params with positional variables for WhatsApp Cloud', async () => {
    const { sendPatientMessage } = await load('template');
    await sendPatientMessage({ mobile: '+96550001234', kind: 'booking_confirmed', params });
    const msg = recorded.find((r) => r.path.endsWith('/conversations/901/messages'));
    expect(msg?.body.template_params).toEqual({
      name: 'booking_confirmed_v1',
      category: 'UTILITY',
      language: 'ar',
      processed_params: { body: { '1': 'فاطمة', '2': 'د. عمر حداد', '3': 'الاثنين', '4': 'حولي', '5': 'AJ-1234' } },
    });
  });

  it('records a failure instead of throwing, and never stores a real OTP', async () => {
    const { sendPatientMessage } = await load('template');
    const result = await sendPatientMessage({ mobile: '+96550001234', kind: 'otp', params: { code: '482913' } });
    expect(result.ok).toBe(false); // no OTP template configured
    expect(outbox[0].status).toBe('failed');
    expect(outbox[0].body).not.toContain('482913');
  });
});
