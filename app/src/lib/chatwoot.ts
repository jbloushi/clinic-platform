import { env } from './env';

/**
 * Chatwoot Application API client — the WhatsApp gateway.
 *
 * Patient messages are posted as normal outgoing messages on the patient's
 * conversation in the WhatsApp inbox (CHATWOOT_WHATSAPP_INBOX_ID); the inbox's
 * channel delivers them. For the prototype that channel is Evolution API (an
 * API-type inbox: Evolution receives every non-private outgoing message on it
 * and sends it to the contact's `identifier`, falling back to `phone_number`);
 * in production it is the WhatsApp Cloud inbox, where messages outside the
 * 24-hour window must carry `template_params`.
 *
 * Contacts are matched by E.164 phone number and never given an `identifier`
 * of ours: Evolution sends to `identifier` first, so overwriting it would
 * misroute messages.
 *
 * Endpoint shapes: https://developers.chatwoot.com/api-reference
 */

export class ChatwootError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ChatwootError';
  }
}

export function isChatwootConfigured(): boolean {
  return Boolean(env.CHATWOOT_BASE_URL && env.CHATWOOT_ACCOUNT_ID && env.CHATWOOT_API_TOKEN && env.CHATWOOT_WHATSAPP_INBOX_ID);
}

const account = () => `/api/v1/accounts/${env.CHATWOOT_ACCOUNT_ID}`;
const inboxId = () => Number(env.CHATWOOT_WHATSAPP_INBOX_ID);

async function chatwootFetch<T = unknown>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(`${env.CHATWOOT_BASE_URL.replace(/\/$/, '')}${path}`, {
    method: opts.method ?? 'GET',
    headers: {
      api_access_token: env.CHATWOOT_API_TOKEN,
      ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
    cache: 'no-store',
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new ChatwootError(res.status, `Chatwoot ${opts.method ?? 'GET'} ${path} → ${res.status}: ${text.slice(0, 500)}`);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

type ContactInbox = { source_id: string; inbox?: { id: number } };
type Contact = { id: number; phone_number?: string | null; contact_inboxes?: ContactInbox[] };

/** Find the contact for this number, or create one on the WhatsApp inbox. */
async function findOrCreateContact(mobile: string, name?: string): Promise<Contact> {
  const search = await chatwootFetch<{ payload: Contact[] }>(`${account()}/contacts/search?q=${encodeURIComponent(mobile)}`);
  const digits = mobile.replace(/\D/g, '');
  const existing = search.payload?.find((c) => (c.phone_number ?? '').replace(/\D/g, '') === digits);
  if (existing) return existing;

  const created = await chatwootFetch<any>(`${account()}/contacts`, {
    method: 'POST',
    body: { inbox_id: inboxId(), phone_number: mobile, name: name || mobile },
  });
  return (created?.payload?.contact ?? created?.payload ?? created) as Contact;
}

/** The contact's source id on our inbox — needed to open a conversation. */
async function sourceIdFor(contact: Contact): Promise<string> {
  const known = contact.contact_inboxes?.find((ci) => ci.inbox?.id === inboxId());
  if (known?.source_id) return known.source_id;
  const full = await chatwootFetch<any>(`${account()}/contacts/${contact.id}`);
  const inboxes: ContactInbox[] = full?.payload?.contact_inboxes ?? full?.contact_inboxes ?? [];
  const match = inboxes.find((ci) => ci.inbox?.id === inboxId());
  if (match?.source_id) return match.source_id;
  const created = await chatwootFetch<ContactInbox>(`${account()}/contacts/${contact.id}/contact_inboxes`, {
    method: 'POST',
    body: { inbox_id: inboxId() },
  });
  return created.source_id;
}

/**
 * The patient's live conversation on the WhatsApp inbox, reusing any that
 * isn't resolved so their history stays in one thread. New conversations
 * start `pending` — the bot's queue — rather than `open`, so automatic
 * messages don't land in agents' unassigned list.
 */
export async function ensureConversation(mobile: string, name?: string): Promise<{ contactId: number; conversationId: number }> {
  const contact = await findOrCreateContact(mobile, name);
  const list = await chatwootFetch<{ payload: { id: number; inbox_id: number; status: string }[] }>(
    `${account()}/contacts/${contact.id}/conversations`,
  ).catch(() => null);
  const live = list?.payload?.find((c) => c.inbox_id === inboxId() && c.status !== 'resolved');
  if (live) return { contactId: contact.id, conversationId: live.id };

  const created = await chatwootFetch<{ id: number }>(`${account()}/conversations`, {
    method: 'POST',
    body: { source_id: await sourceIdFor(contact), inbox_id: inboxId(), contact_id: contact.id, status: 'pending' },
  });
  return { contactId: contact.id, conversationId: created.id };
}

export type TemplateParams = {
  name: string;
  category: 'UTILITY' | 'MARKETING';
  language: string;
  processed_params: { body: Record<string, string> };
};

/** Post an outgoing (patient-visible) message; the inbox channel delivers it. */
export async function postMessage(conversationId: number, content: string, templateParams?: TemplateParams): Promise<void> {
  await chatwootFetch(`${account()}/conversations/${conversationId}/messages`, {
    method: 'POST',
    body: {
      content,
      message_type: 'outgoing',
      private: false,
      content_type: 'text',
      ...(templateParams ? { template_params: templateParams } : {}),
    },
  });
}

/** Internal note on a conversation — visible to agents, never sent to the patient. */
export async function postPrivateNote(conversationId: number, note: string): Promise<void> {
  await chatwootFetch(`${account()}/conversations/${conversationId}/messages`, {
    method: 'POST',
    body: { content: note, message_type: 'outgoing', private: true },
  });
}

/** Best-effort note by phone number; never throws. */
export async function logPrivateNote(mobile: string, note: string): Promise<void> {
  if (!isChatwootConfigured()) return;
  try {
    const { conversationId } = await ensureConversation(mobile);
    await postPrivateNote(conversationId, note);
  } catch {
    // Agent visibility is a convenience, not part of the operation it describes.
  }
}

/** Hand the conversation to a team; with the team's auto-assign on, Chatwoot picks an available agent. */
export async function assignTeam(conversationId: number, teamId: number): Promise<void> {
  await chatwootFetch(`${account()}/conversations/${conversationId}/assignments`, {
    method: 'POST',
    body: { team_id: teamId },
  });
}

export async function setConversationStatus(conversationId: number, status: 'open' | 'pending' | 'resolved' | 'snoozed'): Promise<void> {
  await chatwootFetch(`${account()}/conversations/${conversationId}/toggle_status`, {
    method: 'POST',
    body: { status },
  });
}

export async function listTeams(): Promise<{ id: number; name: string }[]> {
  if (!isChatwootConfigured()) return [];
  const teams = await chatwootFetch<any>(`${account()}/teams`);
  const list: any[] = Array.isArray(teams) ? teams : teams?.payload ?? [];
  return list.map((t) => ({ id: Number(t.id), name: String(t.name) }));
}
