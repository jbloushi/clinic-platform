import { cache } from 'react';
import { redirect } from 'next/navigation';
import { prisma } from '@/lib/db';
import { useMock } from '@/lib/env';
import { getSession, type SessionData } from './session';

type Role = NonNullable<SessionData['staff']>['role'];

/**
 * Whether a signed-in staff account is still switched on. Disabling an account
 * used to block only its next sign-in: the session cookie carried on working
 * until it expired. Checked once per request (`cache`), however many guards
 * and server actions ask. The demo accounts in mock mode have no database row.
 */
export const staffAccountIsActive = cache(async (staffId: string): Promise<boolean> => {
  if (useMock) return true;
  const account = await prisma.staffUser.findUnique({ where: { id: staffId }, select: { active: true } });
  return Boolean(account?.active);
});

export async function requireStaff(roles?: Role[]) {
  const s = await getSession();
  if (!s.staff) redirect('/login?tab=staff');
  if (roles && !roles.includes(s.staff.role)) redirect('/login?tab=staff&forbidden=1');
  // A server component can't clear the cookie, so send them to sign in; every
  // staff page re-checks, so the stale cookie opens nothing in the meantime.
  if (!(await staffAccountIsActive(s.staff.id))) redirect('/login?tab=staff&disabled=1');
  return s.staff;
}

export async function requirePatient() {
  const s = await getSession();
  if (!s.patient) redirect('/login');
  return s.patient;
}

export async function currentUser() {
  const s = await getSession();
  return { staff: s.staff, patient: s.patient };
}
