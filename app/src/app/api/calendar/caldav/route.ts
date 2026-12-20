import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireStaff } from '@/lib/auth/guards';
import { env } from '@/lib/env';
import { encryptionConfigured } from '@/lib/crypto';
import { resolveSpecialist } from '@/lib/calendar/access';
import { assertSafeCalDavUrl, discoverCalendars, ICLOUD_SERVER } from '@/lib/calendar/caldav';
import { CalendarAuthError } from '@/lib/calendar/types';
import { saveConnection } from '@/lib/calendar/sync';

const bodySchema = z.object({
  provider: z.enum(['icloud', 'caldav']),
  username: z.string().min(3).max(200),
  password: z.string().min(4).max(200),
  serverUrl: z.string().max(300).optional(),
  /** Omit to list the account's calendars; give it to save that one. */
  calendarUrl: z.string().max(500).optional(),
  doctor: z.string().optional(),
});

/**
 * Connect an iCloud (or other CalDAV) calendar.
 * Step 1 (no calendarUrl): check the login and return the calendars to choose from.
 * Step 2 (with calendarUrl): save the chosen one. The password is verified
 * again server-side and stored encrypted; it is never returned.
 */
export async function POST(req: NextRequest) {
  const staff = await requireStaff(['doctor', 'admin']);
  if (!encryptionConfigured()) return NextResponse.json({ error: 'not_configured' }, { status: 503 });
  const parsed = bodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'invalid_input' }, { status: 400 });
  const d = parsed.data;

  const specialist = resolveSpecialist(staff, d.doctor);
  if (!specialist) return NextResponse.json({ error: 'not_linked' }, { status: 400 });

  let serverUrl = ICLOUD_SERVER;
  if (d.provider === 'caldav') {
    try {
      serverUrl = assertSafeCalDavUrl(d.serverUrl ?? '', env.CALDAV_ALLOW_PRIVATE_HOSTS === 'true').toString();
    } catch (e) {
      return NextResponse.json({ error: 'bad_server', message: e instanceof Error ? e.message : 'Invalid server address.' }, { status: 400 });
    }
  }
  const creds = { serverUrl, username: d.username.trim(), password: d.password };

  try {
    const calendars = await discoverCalendars(creds);
    if (calendars.length === 0) return NextResponse.json({ error: 'no_calendars' }, { status: 422 });
    if (!d.calendarUrl) return NextResponse.json({ ok: true, step: 'choose', calendars });

    const chosen = calendars.find((c) => c.url === d.calendarUrl);
    if (!chosen) return NextResponse.json({ error: 'unknown_calendar' }, { status: 400 });
    const connection = await saveConnection({
      specialistUuid: specialist,
      provider: d.provider,
      accountLabel: creds.username,
      calendarRef: chosen.url,
      calendarName: chosen.name,
      credentials: creds,
      connectedBy: `staff:${staff.id}`,
    });
    return NextResponse.json({ ok: true, step: 'saved', id: connection.id });
  } catch (error) {
    if (error instanceof CalendarAuthError) return NextResponse.json({ error: 'login_rejected', message: error.message }, { status: 401 });
    console.error('[calendar] CalDAV connect failed:', error);
    return NextResponse.json({ error: 'connect_failed', message: 'Could not reach the calendar server. Check the details and try again.' }, { status: 502 });
  }
}
