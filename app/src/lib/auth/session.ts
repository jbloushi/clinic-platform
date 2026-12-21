import { getIronSession, type SessionOptions } from 'iron-session';
import { cookies } from 'next/headers';
import { env } from '@/lib/env';

export type SessionData = {
  staff?: {
    id: string;
    email: string;
    role: 'reception' | 'doctor' | 'admin' | 'finance';
    firstName: string;
    lastName: string;
    openemrUserId?: string;
  };
  patient?: {
    id: string;
    mobile: string;
    firstName?: string;
    lastName?: string;
    openemrPatientUuid?: string;
  };
};

/**
 * Sign-ins last 12 hours, not the library's default 14 days: long enough for a
 * working day or a visit to the clinic, short enough that a forgotten shared
 * phone or desk computer doesn't stay open for two weeks.
 */
export const SESSION_TTL_SECONDS = 60 * 60 * 12;

const options: SessionOptions = {
  password: env.AUTH_SESSION_SECRET,
  cookieName: 'clinic_session',
  ttl: SESSION_TTL_SECONDS,
  cookieOptions: {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.APP_ENV === 'production',
  },
};

export async function getSession() {
  const store = await cookies();
  return getIronSession<SessionData>(store, options);
}
