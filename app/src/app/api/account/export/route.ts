import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { getSession } from '@/lib/auth/session';
import { buildRecordExport, exportResponse } from '@/lib/clinical/export';

/** A signed-in patient downloads their own record. */
export async function GET() {
  const session = await getSession();
  if (!session.patient) return NextResponse.json({ error: 'auth_required' }, { status: 401 });
  const identity = await prisma.patientIdentity.findUnique({
    where: { id: session.patient.id },
    select: { openemrPatientUuid: true },
  });
  if (!identity?.openemrPatientUuid) return NextResponse.json({ error: 'no_record' }, { status: 404 });
  const data = await buildRecordExport(identity.openemrPatientUuid);
  if (!data) return NextResponse.json({ error: 'no_record' }, { status: 404 });
  return exportResponse(data, 'my-medical-record');
}
