import { createDAVClient, type DAVCalendar } from 'tsdav';
import { busyFromIcs, buildIcs } from './ics';
import { CalendarAuthError, type BusyBlock, type CalendarDriver, type CalendarEventInput, type ExistingEntry } from './types';

/**
 * CalDAV (iCloud, Fastmail, Nextcloud, …) through tsdav. iCloud has no OAuth,
 * so the doctor creates an *app-specific password* at appleid.apple.com and
 * pastes it once; it is stored encrypted and used only for this calendar.
 */

export const ICLOUD_SERVER = 'https://caldav.icloud.com';

export type CalDavCredentials = { serverUrl: string; username: string; password: string };

async function connect(creds: CalDavCredentials) {
  try {
    return await createDAVClient({
      serverUrl: creds.serverUrl,
      credentials: { username: creds.username, password: creds.password },
      authMethod: 'Basic',
      defaultAccountType: 'caldav',
    });
  } catch (error) {
    throw asAuthError(error);
  }
}

function asAuthError(error: unknown): Error {
  const message = error instanceof Error ? error.message : String(error);
  if (/\b401\b|unauthori[sz]ed|invalid credentials|authenticat/i.test(message)) {
    return new CalendarAuthError('The calendar login was rejected. For iCloud, use an app-specific password (not your Apple ID password) and reconnect.');
  }
  return error instanceof Error ? error : new Error(message);
}

export type FoundCalendar = { url: string; name: string };

/** Calendars on the account that can hold appointments (not reminder lists). */
export async function discoverCalendars(creds: CalDavCredentials): Promise<FoundCalendar[]> {
  const client = await connect(creds);
  let calendars: DAVCalendar[];
  try {
    calendars = await client.fetchCalendars();
  } catch (error) {
    throw asAuthError(error);
  }
  return calendars
    .filter((c) => !c.components || c.components.includes('VEVENT'))
    .map((c) => ({ url: c.url, name: typeof c.displayName === 'string' && c.displayName ? c.displayName : 'Calendar' }));
}

export class CalDavDriver implements CalendarDriver {
  constructor(
    private creds: CalDavCredentials,
    private calendarUrl: string,
  ) {}

  private calendar(): DAVCalendar {
    return { url: this.calendarUrl } as DAVCalendar;
  }

  async upsertEvent(event: CalendarEventInput, existing?: ExistingEntry): Promise<ExistingEntry> {
    const client = await connect(this.creds);
    const filename = `${event.uid}.ics`;
    const iCalString = buildIcs(event, { sequence: existing ? Math.floor(Date.now() / 1000) % 1_000_000 : 0 });
    try {
      if (existing) {
        const res = await client.updateCalendarObject({ calendarObject: { url: existing.externalId, data: iCalString, etag: existing.etag ?? undefined } });
        if (res.status === 404) return this.upsertEvent(event); // removed by the doctor: recreate
        if (!res.ok) throw new Error(`CalDAV update failed: ${res.status}`);
        return { externalId: existing.externalId, etag: res.headers.get('etag') };
      }
      const res = await client.createCalendarObject({ calendar: this.calendar(), filename, iCalString });
      // 412 = the object already exists (a retry after a lost response): overwrite it.
      if (res.status === 412) {
        const url = new URL(filename, this.calendarUrl.endsWith('/') ? this.calendarUrl : `${this.calendarUrl}/`).toString();
        return this.upsertEvent(event, { externalId: url });
      }
      if (!res.ok) throw new Error(`CalDAV create failed: ${res.status} ${await res.text().catch(() => '')}`.slice(0, 240));
      const url = new URL(filename, this.calendarUrl.endsWith('/') ? this.calendarUrl : `${this.calendarUrl}/`).toString();
      return { externalId: url, etag: res.headers.get('etag') };
    } catch (error) {
      throw asAuthError(error);
    }
  }

  async deleteEvent(existing: ExistingEntry): Promise<void> {
    const client = await connect(this.creds);
    try {
      const res = await client.deleteCalendarObject({ calendarObject: { url: existing.externalId, etag: existing.etag ?? undefined } });
      if (!res.ok && res.status !== 404 && res.status !== 410) throw new Error(`CalDAV delete failed: ${res.status}`);
    } catch (error) {
      throw asAuthError(error);
    }
  }

  async listBusy(from: Date, to: Date): Promise<BusyBlock[]> {
    const client = await connect(this.creds);
    let objects;
    try {
      // Repeats are expanded locally (ics.ts): not every server expands them.
      objects = await client.fetchCalendarObjects({ calendar: this.calendar(), timeRange: { start: from.toISOString(), end: to.toISOString() } });
    } catch (error) {
      throw asAuthError(error);
    }
    return objects.flatMap((o) => (typeof o.data === 'string' ? busyFromIcs(o.data, from, to) : []));
  }
}

/**
 * The CalDAV address is typed by a user and fetched by the server, so it must
 * be https and must not point at the machine itself or the internal network
 * (otherwise a login form becomes a way to probe internal services).
 */
export function assertSafeCalDavUrl(raw: string, allowPrivate: boolean): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('That server address is not a valid web address.');
  }
  if (allowPrivate) return url;
  if (url.protocol !== 'https:') throw new Error('The calendar server address must start with https://');
  const host = url.hostname.toLowerCase();
  const privateIpv4 = /^(10\.|127\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host);
  const privateIpv6 = host === '[::1]' || host.startsWith('[fc') || host.startsWith('[fd') || host.startsWith('[fe80');
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal') || privateIpv4 || privateIpv6) {
    throw new Error('That server address is not allowed.');
  }
  return url;
}
