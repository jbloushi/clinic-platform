import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireStaff } from '@/lib/auth/guards';
import { getDataProvider } from '@/lib/data';
import { normalizeMobile } from '@/lib/auth/mobile';
import { setCivilId } from '@/lib/patient/civil-id';

const bodySchema = z.object({ civilId: z.string().min(1).max(40) });

/**
 * Reception records a Civil ID from the physical card. `[id]` is the EMR patient
 * id (what the ops patient page is keyed by); the number is stored on the linked
 * online identity, which is created from the patient's mobile if they have none.
 */
export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const staff = await requireStaff(['reception', 'admin']);
  const { id } = await params;
  const parsed = bodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'empty' }, { status: 400 });

  let identity = await prisma.patientIdentity.findUnique({ where: { openemrPatientUuid: id } });
  if (!identity) {
    const patient = await getDataProvider().getPatientById(id);
    if (!patient) return NextResponse.json({ error: 'not_found' }, { status: 404 });
    const mobile = normalizeMobile(patient.mobile ?? '');
    if (mobile.length < 9) return NextResponse.json({ error: 'no_mobile' }, { status: 400 });
    const byMobile = await prisma.patientIdentity.findUnique({ where: { mobile } });
    if (byMobile?.openemrPatientUuid && byMobile.openemrPatientUuid !== id) {
      return NextResponse.json({ error: 'in_use' }, { status: 409 });
    }
    identity = byMobile
      ? await prisma.patientIdentity.update({ where: { id: byMobile.id }, data: { openemrPatientUuid: id } })
      : await prisma.patientIdentity.create({
          data: { mobile, firstName: patient.firstName, lastName: patient.lastName, openemrPatientUuid: id },
        });
  }

  const result = await setCivilId(identity.id, parsed.data.civilId, `staff:${staff.email ?? staff.id}`);
  if (!result.ok) {
    const status = result.error === 'in_use' ? 409 : result.error === 'not_configured' ? 503 : 400;
    return NextResponse.json({ error: result.error }, { status });
  }
  return NextResponse.json({ ok: true, last4: result.last4 });
}
