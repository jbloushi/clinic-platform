import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { getSession } from '@/lib/auth/session';
import { normalizeMobile, toAsciiDigits } from '@/lib/auth/mobile';
import { verifyOtp } from '@/lib/auth/otp';
import { getLocale } from '@/lib/i18n-server';
import { namesToStore } from '@/lib/patient/names';

const bodySchema = z.object({
  mobile: z.string().min(6),
  code: z.string().length(6),
  firstName: z.string().optional(),
  lastName: z.string().optional(),
});

export async function POST(req: NextRequest) {
  const parsed = bodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'invalid_input' }, { status: 400 });

  const mobile = normalizeMobile(parsed.data.mobile);
  const result = await verifyOtp(mobile, toAsciiDigits(parsed.data.code));
  if (!result.ok) {
    return NextResponse.json(
      { error: result.reason, attemptsLeft: result.reason === 'invalid_code' ? result.attemptsLeft : 0 },
      { status: result.reason === 'locked' ? 429 : 401 },
    );
  }

  // WhatsApp messages follow the language the patient used on the website.
  const preferredLanguage = (await getLocale()) === 'ar' ? 'ar' : 'en';
  // A name typed at sign-in only fills a gap; it never renames an existing account.
  const existing = await prisma.patientIdentity.findUnique({ where: { mobile }, select: { firstName: true, lastName: true } });
  const names = namesToStore(existing, parsed.data);
  const identity = await prisma.patientIdentity.upsert({
    where: { mobile },
    update: { preferredLanguage, ...names, lastLoginAt: new Date() },
    create: { mobile, preferredLanguage, ...names, lastLoginAt: new Date() },
  });

  const session = await getSession();
  session.staff = undefined;
  session.patient = {
    id: identity.id,
    mobile: identity.mobile,
    firstName: identity.firstName ?? undefined,
    lastName: identity.lastName ?? undefined,
    openemrPatientUuid: identity.openemrPatientUuid ?? undefined,
  };
  await session.save();

  await prisma.sessionLog.create({
    data: { subject: `patient:${identity.id}`, event: 'login' },
  });

  return NextResponse.json({ ok: true, redirect: '/account/appointments' });
}
