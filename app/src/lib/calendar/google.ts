import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { env } from '@/lib/env';
import { clinicDateTimeToUtc } from '@/lib/clinic-time';
import { CalendarAuthError, type BusyBlock, type CalendarDriver, type CalendarEventInput, type ExistingEntry } from './types';

/**
 * Google Calendar over plain REST (no SDK): OAuth for the doctor's consent,
 * then events written to — and busy times read from — their primary calendar.
 *
 * Scopes are the narrowest that do the job: `calendar.events` (create/edit the
 * clinic's own entries, read event times) plus `openid email` (to show which
 * account is connected). Titles/attendees of the doctor's own events are never
 * stored; only start and end times are.
 */

export const GOOGLE_SCOPES = ['openid', 'email', 'https://www.googleapis.com/auth/calendar.events'];

export function googleConfigured(): boolean {
  return Boolean(env.GOOGLE_OAUTH_CLIENT_ID && env.GOOGLE_OAUTH_CLIENT_SECRET);
}

export const googleRedirectUri = () => `${env.APP_PUBLIC_URL.replace(/\/$/, '')}/api/calendar/google/callback`;

/* ------------------------------ signed state ------------------------------ */

/**
 * The OAuth `state` ties the browser's return trip to the staff member who
 * started it, and expires — so a callback can't be replayed or forged.
 */
export function signState(payload: { staffId: string; specialistUuid: string }): string {
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Date.now() + 10 * 60_000, n: randomBytes(6).toString('hex') })).toString('base64url');
  const sig = createHmac('sha256', env.AUTH_SESSION_SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyState(state: string): { staffId: string; specialistUuid: string } | null {
  const [body, sig] = state.split('.');
  if (!body || !sig) return null;
  const expected = createHmac('sha256', env.AUTH_SESSION_SECRET).update(body).digest('base64url');
  if (sig.length !== expected.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    return p.exp > Date.now() ? { staffId: p.staffId, specialistUuid: p.specialistUuid } : null;
  } catch {
    return null;
  }
}

export function googleAuthUrl(state: string): string {
  const q = new URLSearchParams({
    client_id: env.GOOGLE_OAUTH_CLIENT_ID,
    redirect_uri: googleRedirectUri(),
    response_type: 'code',
    scope: GOOGLE_SCOPES.join(' '),
    // offline + consent: we need a refresh token every time, even on reconnect.
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state,
  });
  return `${env.GOOGLE_AUTH_URL}?${q}`;
}

/* --------------------------------- tokens --------------------------------- */

type TokenResponse = { access_token: string; expires_in: number; refresh_token?: string; id_token?: string; error?: string; error_description?: string };

async function tokenRequest(params: Record<string, string>): Promise<TokenResponse> {
  const res = await fetch(env.GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env.GOOGLE_OAUTH_CLIENT_ID, client_secret: env.GOOGLE_OAUTH_CLIENT_SECRET, ...params }),
    cache: 'no-store',
    signal: AbortSignal.timeout(15_000),
  });
  const data = (await res.json().catch(() => ({}))) as TokenResponse;
  if (!res.ok || data.error) {
    const message = `${data.error ?? res.status}${data.error_description ? `: ${data.error_description}` : ''}`;
    // invalid_grant = access revoked or expired — the doctor has to reconnect.
    if (data.error === 'invalid_grant' || res.status === 400 || res.status === 401) throw new CalendarAuthError(`Google sign-in is no longer valid (${message}). Please reconnect.`);
    throw new Error(`Google token request failed: ${message}`);
  }
  return data;
}

export async function exchangeCode(code: string): Promise<{ refreshToken: string; accessToken: string; email: string | null }> {
  const t = await tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: googleRedirectUri() });
  if (!t.refresh_token) throw new Error('Google did not return offline access. Please try again and allow access.');
  let email: string | null = null;
  if (t.id_token) {
    try {
      email = JSON.parse(Buffer.from(t.id_token.split('.')[1], 'base64url').toString('utf8')).email ?? null;
    } catch {
      /* label falls back below */
    }
  }
  return { refreshToken: t.refresh_token, accessToken: t.access_token, email };
}

const accessCache = new Map<string, { token: string; expires: number }>();

async function accessToken(refreshToken: string, force = false): Promise<string> {
  const cached = accessCache.get(refreshToken);
  if (!force && cached && cached.expires > Date.now() + 60_000) return cached.token;
  const t = await tokenRequest({ grant_type: 'refresh_token', refresh_token: refreshToken });
  accessCache.set(refreshToken, { token: t.access_token, expires: Date.now() + t.expires_in * 1000 });
  return t.access_token;
}

/* --------------------------------- driver --------------------------------- */

export class GoogleDriver implements CalendarDriver {
  constructor(
    private refreshToken: string,
    private calendarId = 'primary',
  ) {}

  private async call(path: string, init: RequestInit = {}, retry = true): Promise<Response> {
    const token = await accessToken(this.refreshToken, !retry);
    const res = await fetch(`${env.GOOGLE_CALENDAR_API}/calendars/${encodeURIComponent(this.calendarId)}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
      cache: 'no-store',
      signal: AbortSignal.timeout(20_000),
    });
    if (res.status === 401 && retry) return this.call(path, init, false); // token expired early
    if (res.status === 401 || res.status === 403) {
      const text = await res.text().catch(() => '');
      if (res.status === 401 || /insufficient|forbidden|accessNotConfigured|notFound/i.test(text)) throw new CalendarAuthError(`Google refused access (${res.status}). Please reconnect.`);
    }
    return res;
  }

  async upsertEvent(event: CalendarEventInput, existing?: ExistingEntry): Promise<ExistingEntry> {
    const body = {
      summary: event.summary,
      description: event.description,
      location: event.location,
      start: { dateTime: event.start.toISOString() },
      end: { dateTime: event.end.toISOString() },
      reminders: { useDefault: true },
      // Lets the busy-time reader recognise (and skip) the clinic's own entries.
      extendedProperties: { private: { clinicBooking: event.bookingId } },
    };
    const res = existing
      ? await this.call(`/events/${encodeURIComponent(existing.externalId)}`, { method: 'PATCH', body: JSON.stringify(body) })
      : await this.call('/events', { method: 'POST', body: JSON.stringify(body) });
    if (existing && res.status === 404) return this.upsertEvent(event); // deleted by the doctor: recreate
    if (!res.ok) throw new Error(`Google event ${existing ? 'update' : 'create'} failed: ${res.status} ${(await res.text().catch(() => '')).slice(0, 200)}`);
    const data = (await res.json()) as { id: string; etag?: string };
    return { externalId: data.id, etag: data.etag ?? null };
  }

  async deleteEvent(existing: ExistingEntry): Promise<void> {
    const res = await this.call(`/events/${encodeURIComponent(existing.externalId)}`, { method: 'DELETE' });
    if (!res.ok && res.status !== 404 && res.status !== 410) throw new Error(`Google event delete failed: ${res.status}`);
  }

  async listBusy(from: Date, to: Date): Promise<BusyBlock[]> {
    const blocks: BusyBlock[] = [];
    let pageToken: string | undefined;
    do {
      const q = new URLSearchParams({
        timeMin: from.toISOString(),
        timeMax: to.toISOString(),
        singleEvents: 'true',
        orderBy: 'startTime',
        maxResults: '250',
        // Only what's needed to decide busy/free — no titles, attendees or notes.
        fields: 'nextPageToken,items(status,transparency,eventType,start,end,extendedProperties/private,attendees(self,responseStatus))',
        ...(pageToken ? { pageToken } : {}),
      });
      const res = await this.call(`/events?${q}`);
      if (!res.ok) throw new Error(`Google event list failed: ${res.status} ${(await res.text().catch(() => '')).slice(0, 200)}`);
      const data = (await res.json()) as { nextPageToken?: string; items?: GoogleEvent[] };
      for (const item of data.items ?? []) {
        const block = busyOf(item);
        if (block) blocks.push(block);
      }
      pageToken = data.nextPageToken;
    } while (pageToken);
    return blocks;
  }
}

type GoogleEvent = {
  status?: string;
  transparency?: string;
  eventType?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
  extendedProperties?: { private?: Record<string, string> };
  attendees?: { self?: boolean; responseStatus?: string }[];
};

/** Does this event make the doctor busy? (exported for tests) */
export function busyOf(e: GoogleEvent): BusyBlock | null {
  if (e.status === 'cancelled') return null;
  if (e.transparency === 'transparent') return null; // shown as "free"
  if (e.eventType === 'birthday' || e.eventType === 'workingLocation') return null;
  if (e.extendedProperties?.private?.clinicBooking) return null; // our own entry
  if (e.attendees?.some((a) => a.self && a.responseStatus === 'declined')) return null;
  if (e.start?.dateTime && e.end?.dateTime) return { start: new Date(e.start.dateTime), end: new Date(e.end.dateTime) };
  if (e.start?.date && e.end?.date) {
    // All-day: the clinic's own days, midnight to midnight (end date is exclusive).
    return { start: clinicDateTimeToUtc(e.start.date, '00:00'), end: clinicDateTimeToUtc(e.end.date, '00:00') };
  }
  return null;
}
