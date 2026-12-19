import { NextRequest, NextResponse } from 'next/server';
import { requireStaff } from '@/lib/auth/guards';
import { env } from '@/lib/env';
import { encryptionConfigured } from '@/lib/crypto';
import { resolveSpecialist } from '@/lib/calendar/access';
import { googleAuthUrl, googleConfigured, signState } from '@/lib/calendar/google';

/** Start "Connect Google Calendar": send the doctor to Google's consent screen. */
export async function GET(req: NextRequest) {
  const staff = await requireStaff(['doctor', 'admin']);
  const base = env.APP_PUBLIC_URL.replace(/\/$/, '');
  const back = (query: string) => NextResponse.redirect(`${base}/doctor/calendar?${query}`);
  const specialist = resolveSpecialist(staff, new URL(req.url).searchParams.get('doctor'));
  if (!specialist) return back('error=not_linked');
  if (!googleConfigured() || !encryptionConfigured()) return back('error=google_not_configured');
  return NextResponse.redirect(googleAuthUrl(signState({ staffId: staff.id, specialistUuid: specialist })));
}
