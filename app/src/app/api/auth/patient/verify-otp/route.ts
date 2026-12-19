import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { getSession } from '@/lib/auth/session';
import { normalizeMobile, toAsciiDigits } from '@/lib/auth/mobile';
import { verifyOtp } from '@/lib/auth/otp';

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

  const identity = await prisma.patientIdentity.upsert({
    where: { mobile },
    update: {
      firstName: parsed.data.firstName ?? undefined,
      lastName: parsed.data.lastName ?? undefined,
      lastLoginAt: new Date(),
    },
    create: {
      mobile,
      firstName: parsed.data.firstName,
      lastName: parsed.data.lastName,
      lastLoginAt: new Date(),
    },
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
