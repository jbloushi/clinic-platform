import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { getSession } from '@/lib/auth/session';
import { canChangeName, missingNameParts, namesToStore } from '@/lib/patient/names';

const bodySchema = z.object({
  firstName: z.string().trim().max(60).optional(),
  lastName: z.string().trim().max(60).optional(),
  /** Replace the name they have (a correction), rather than only filling a gap. */
  change: z.boolean().optional(),
});

/**
 * Add the name an account is missing (a patient who signed in without giving
 * one). Only fills gaps — an existing name is never changed here, so the record
 * the clinic holds can't be rewritten by whoever is at the keyboard.
 */
export async function PUT(req: NextRequest) {
  const session = await getSession();
  if (!session.patient) return NextResponse.json({ error: 'auth_required' }, { status: 401 });
  const parsed = bodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'invalid_input' }, { status: 400 });

  const identity = await prisma.patientIdentity.findUnique({
    where: { id: session.patient.id },
    select: { firstName: true, lastName: true, openemrPatientUuid: true },
  });
  if (!identity) return NextResponse.json({ error: 'auth_required' }, { status: 401 });

  if (parsed.data.change) {
    const firstName = parsed.data.firstName?.trim();
    const lastName = parsed.data.lastName?.trim();
    if (!firstName || !lastName) return NextResponse.json({ error: 'name_required' }, { status: 400 });
    if (!canChangeName(identity)) return NextResponse.json({ error: 'name_locked' }, { status: 409 });
    await prisma.patientIdentity.update({ where: { id: session.patient.id }, data: { firstName, lastName } });
    session.patient = { ...session.patient, firstName, lastName };
    await session.save();
    return NextResponse.json({ ok: true });
  }

  const names = namesToStore(identity, parsed.data);
  const stillMissing = missingNameParts({
    firstName: identity.firstName ?? names.firstName,
    lastName: identity.lastName ?? names.lastName,
  });
  if (stillMissing.first || stillMissing.last) return NextResponse.json({ error: 'name_required' }, { status: 400 });

  if (names.firstName || names.lastName) {
    await prisma.patientIdentity.update({ where: { id: session.patient.id }, data: names });
    session.patient = {
      ...session.patient,
      ...(names.firstName && { firstName: names.firstName }),
      ...(names.lastName && { lastName: names.lastName }),
    };
    await session.save();
  }
  return NextResponse.json({ ok: true });
}
