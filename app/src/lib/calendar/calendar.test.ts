import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const KEY = 'a'.repeat(64);

async function load<T>(path: string, env: Record<string, string> = {}): Promise<T> {
  vi.resetModules();
  vi.stubEnv('AUTH_SESSION_SECRET', 's'.repeat(40));
  vi.stubEnv('CALENDAR_TOKEN_ENCRYPTION_KEY', KEY);
  vi.stubEnv('GOOGLE_OAUTH_CLIENT_ID', 'client-id');
  vi.stubEnv('GOOGLE_OAUTH_CLIENT_SECRET', 'client-secret');
  vi.stubEnv('GOOGLE_CALENDAR_API', 'https://gcal.test/calendar/v3');
  vi.stubEnv('GOOGLE_TOKEN_URL', 'https://gtoken.test/token');
  vi.stubEnv('APP_PUBLIC_URL', 'https://clinic.test');
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  return (await import(path)) as T;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('credential encryption', () => {
  it('round-trips and never stores the secret in clear', async () => {
    const { encryptJson, decryptJson } = await load<typeof import('@/lib/crypto')>('@/lib/crypto');
    const stored = encryptJson({ password: 'abcd-efgh-ijkl-mnop' });
    expect(stored.startsWith('v1.')).toBe(true);
    expect(stored).not.toContain('abcd');
    expect(decryptJson<{ password: string }>(stored).password).toBe('abcd-efgh-ijkl-mnop');
  });
  it('rejects tampering and a different key', async () => {
    const m = await load<typeof import('@/lib/crypto')>('@/lib/crypto');
    const stored = m.encryptJson({ a: 1 });
    const parts = stored.split('.');
    parts[3] = Buffer.from('tampered').toString('base64url');
    expect(() => m.decryptJson(parts.join('.'))).toThrow();
    const other = await load<typeof import('@/lib/crypto')>('@/lib/crypto', { CALENDAR_TOKEN_ENCRYPTION_KEY: 'b'.repeat(64) });
    expect(() => other.decryptJson(stored)).toThrow();
  });
  it('refuses to run without a proper key', async () => {
    const m = await load<typeof import('@/lib/crypto')>('@/lib/crypto', { CALENDAR_TOKEN_ENCRYPTION_KEY: 'short' });
    expect(m.encryptionConfigured()).toBe(false);
    expect(() => m.encryptJson({})).toThrow(/64 hex/);
  });
});

describe('Google OAuth state', () => {
  it('accepts its own state and rejects forged or expired ones', async () => {
    const g = await load<typeof import('./google')>('./google');
    const state = g.signState({ staffId: 'staff-1', specialistUuid: 'mock-practitioner-2' });
    expect(g.verifyState(state)).toEqual({ staffId: 'staff-1', specialistUuid: 'mock-practitioner-2' });
    const [body] = state.split('.');
    expect(g.verifyState(`${body}.AAAA`)).toBeNull();
    expect(g.verifyState('garbage')).toBeNull();
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 11 * 60_000);
    expect(g.verifyState(state)).toBeNull();
    vi.useRealTimers();
  });
  it('builds a consent URL asking for offline access with narrow scopes', async () => {
    const g = await load<typeof import('./google')>('./google');
    const url = new URL(g.googleAuthUrl('st'));
    expect(url.searchParams.get('access_type')).toBe('offline');
    expect(url.searchParams.get('redirect_uri')).toBe('https://clinic.test/api/calendar/google/callback');
    expect(url.searchParams.get('scope')).toBe('openid email https://www.googleapis.com/auth/calendar.events');
    expect(url.searchParams.get('state')).toBe('st');
  });
});

describe('Google busy rules', () => {
  it('counts real busy events and skips free, cancelled, declined, our own and all-day birthdays', async () => {
    const { busyOf } = await load<typeof import('./google')>('./google');
    const t = (s: string, e: string) => ({ start: { dateTime: s }, end: { dateTime: e } });
    expect(busyOf(t('2026-12-22T06:00:00Z', '2026-12-22T07:00:00Z'))).toEqual({ start: new Date('2026-12-22T06:00:00Z'), end: new Date('2026-12-22T07:00:00Z') });
    expect(busyOf({ ...t('2026-12-22T06:00:00Z', '2026-12-22T07:00:00Z'), transparency: 'transparent' })).toBeNull();
    expect(busyOf({ ...t('2026-12-22T06:00:00Z', '2026-12-22T07:00:00Z'), status: 'cancelled' })).toBeNull();
    expect(busyOf({ ...t('2026-12-22T06:00:00Z', '2026-12-22T07:00:00Z'), attendees: [{ self: true, responseStatus: 'declined' }] })).toBeNull();
    expect(busyOf({ ...t('2026-12-22T06:00:00Z', '2026-12-22T07:00:00Z'), extendedProperties: { private: { clinicBooking: 'abc' } } })).toBeNull();
    expect(busyOf({ start: { date: '2026-12-24' }, end: { date: '2026-12-25' }, eventType: 'birthday' })).toBeNull();
    // An all-day entry that is genuinely busy covers the clinic's whole day.
    expect(busyOf({ start: { date: '2026-12-24' }, end: { date: '2026-12-25' } })).toEqual({ start: new Date('2026-12-23T21:00:00Z'), end: new Date('2026-12-24T21:00:00Z') });
  });
});

describe('Google driver requests', () => {
  const calls: { url: string; method: string; body?: any; auth?: string }[] = [];
  beforeEach(() => {
    calls.length = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: any = {}) => {
        calls.push({ url, method: init.method ?? 'GET', body: init.body && typeof init.body === 'string' && init.body.startsWith('{') ? JSON.parse(init.body) : init.body, auth: init.headers?.Authorization });
        const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
        if (url === 'https://gtoken.test/token') return json({ access_token: 'at-1', expires_in: 3600 });
        if (url.includes('/events?') ) return json({ items: [{ start: { dateTime: '2026-12-22T06:00:00Z' }, end: { dateTime: '2026-12-22T07:00:00Z' } }, { transparency: 'transparent', start: { dateTime: '2026-12-22T09:00:00Z' }, end: { dateTime: '2026-12-22T10:00:00Z' } }] });
        if (init.method === 'POST') return json({ id: 'evt1', etag: '"e1"' });
        if (init.method === 'PATCH') return json({ id: 'evt1', etag: '"e2"' });
        if (init.method === 'DELETE') return new Response(null, { status: 204 });
        return json({}, 404);
      }),
    );
  });

  const event = { uid: 'booking-x@draljarallah.clinic', bookingId: 'x', summary: 'Clinic appointment', description: 'Booking AJ-1', location: 'Hawally', start: new Date('2026-12-22T07:00:00Z'), end: new Date('2026-12-22T07:30:00Z') };

  it('creates, updates and deletes with a refreshed access token and no patient data', async () => {
    const { GoogleDriver } = await load<typeof import('./google')>('./google');
    const d = new GoogleDriver('refresh-1');
    const created = await d.upsertEvent(event);
    expect(created).toEqual({ externalId: 'evt1', etag: '"e1"' });
    const create = calls.find((c) => c.method === 'POST' && c.url.includes('/events'))!;
    expect(create.url).toBe('https://gcal.test/calendar/v3/calendars/primary/events');
    expect(create.auth).toBe('Bearer at-1');
    expect(create.body).toMatchObject({ summary: 'Clinic appointment', start: { dateTime: '2026-12-22T07:00:00.000Z' }, extendedProperties: { private: { clinicBooking: 'x' } } });
    expect(JSON.stringify(create.body)).not.toMatch(/patient name/i);

    await d.upsertEvent(event, created);
    expect(calls.some((c) => c.method === 'PATCH' && c.url.endsWith('/events/evt1'))).toBe(true);
    await d.deleteEvent(created);
    expect(calls.some((c) => c.method === 'DELETE' && c.url.endsWith('/events/evt1'))).toBe(true);
    // One token fetch served all three calls.
    expect(calls.filter((c) => c.url === 'https://gtoken.test/token')).toHaveLength(1);
  });

  it('reads only busy times from the list', async () => {
    const { GoogleDriver } = await load<typeof import('./google')>('./google');
    const blocks = await new GoogleDriver('refresh-2').listBusy(new Date('2026-12-20T00:00:00Z'), new Date('2027-01-01T00:00:00Z'));
    expect(blocks).toEqual([{ start: new Date('2026-12-22T06:00:00Z'), end: new Date('2026-12-22T07:00:00Z') }]);
    const list = calls.find((c) => c.url.includes('/events?'))!;
    expect(new URL(list.url).searchParams.get('fields')).not.toMatch(/summary|description|attendees\(email/);
  });

  it('turns a revoked refresh token into a reconnect error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'invalid_grant', error_description: 'Token has been revoked' }), { status: 400 })));
    const { GoogleDriver } = await load<typeof import('./google')>('./google');
    const types = await import('./types');
    await expect(new GoogleDriver('revoked').listBusy(new Date(), new Date())).rejects.toBeInstanceOf(types.CalendarAuthError);
  });
});

describe('CalDAV server address safety', () => {
  it('only allows public https servers', async () => {
    const { assertSafeCalDavUrl } = await load<typeof import('./caldav')>('./caldav');
    expect(assertSafeCalDavUrl('https://caldav.icloud.com', false).hostname).toBe('caldav.icloud.com');
    for (const bad of ['http://caldav.example.com', 'https://localhost/', 'https://127.0.0.1/', 'https://10.0.0.5/dav', 'https://192.168.1.10', 'https://172.16.0.1', 'https://169.254.169.254/latest', 'https://[::1]/', 'https://printer.local/', 'not a url']) {
      expect(() => assertSafeCalDavUrl(bad, false), bad).toThrow();
    }
    expect(assertSafeCalDavUrl('http://localhost:5232/', true).port).toBe('5232');
  });
});
