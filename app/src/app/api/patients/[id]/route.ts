import { NextRequest, NextResponse } from 'next/server';
import { getDataProvider } from '@/lib/data';
import { requireStaff } from '@/lib/auth/guards';
import { logChartAccess } from '@/lib/clinical/access';
import { patientDetailsSchema } from '@/lib/patient/details';

/** Edit a registered patient's details (reception and admins). The change is logged first. */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const staff = await requireStaff(['reception', 'admin']);
  const { id } = await params;
  const parsed = patientDetailsSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: 'invalid_input', message: parsed.error.issues[0]?.message ?? 'Check the details' }, { status: 400 });
  }
  const changed = Object.keys(parsed.data);
  if (changed.length === 0) return NextResponse.json({ error: 'nothing_to_change' }, { status: 400 });

  const dp = getDataProvider();
  if (!(await dp.getPatientById(id))) return NextResponse.json({ error: 'not_found' }, { status: 404 });

  await logChartAccess(staff, id, 'edit_details', changed.join(', '));
  try {
    const patient = await dp.updatePatient(id, parsed.data);
    return NextResponse.json({ ok: true, patient });
  } catch (e: any) {
    return NextResponse.json({ error: 'server_error', message: e?.message ?? 'Could not save' }, { status: 500 });
  }
}
