import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth/session';
import { env } from '@/lib/env';
import { exchangeCode, verifyState } from '@/lib/calendar/google';
import { saveConnection } from '@/lib/calendar/sync';

/** Google sends the doctor back here with a one-time code. */
export async function GET(req: NextRequest) {
  const base = env.APP_PUBLIC_URL.replace(/\/$/, '');
  const back = (query: string) => NextResponse.redirect(`${base}/doctor/calendar?${query}`);
  const params = new URL(req.url).searchParams;

  if (params.get('error')) return back(params.get('error') === 'access_denied' ? 'error=google_denied' : 'error=google_failed');
  const state = verifyState(params.get('state') ?? '');
  const code = params.get('code');
  const session = await getSession();
  // The return trip must belong to the staff member who started it.
  if (!state || !code || !session.staff || session.staff.id !== state.staffId) return back('error=google_failed');

  try {
    const { refreshToken, email } = await exchangeCode(code);
    await saveConnection({
      specialistUuid: state.specialistUuid,
      provider: 'google',
      accountLabel: email ?? 'Google account',
      calendarRef: 'primary',
      calendarName: email ?? 'Primary calendar',
      credentials: { refreshToken },
      connectedBy: `staff:${session.staff.id}`,
    });
    return back('connected=google');
  } catch (error) {
    console.error('[calendar] Google connect failed:', error);
    return back('error=google_failed');
  }
}
