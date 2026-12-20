import { NextResponse } from 'next/server';
import { requireStaff } from '@/lib/auth/guards';
import { canOpenChart, logChartAccess } from '@/lib/clinical/access';
import { buildRecordExport, exportResponse } from '@/lib/clinical/export';

/** Download a patient's whole record as JSON (admin, or the treating doctor). Logged. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const staff = await requireStaff(['doctor', 'admin']);
  const { id } = await params;
  if (!(await canOpenChart(staff, id))) {
    await logChartAccess(staff, id, 'access_denied', 'record export');
    return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  }
  const data = await buildRecordExport(id);
  if (!data) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  await logChartAccess(staff, id, 'export_record');
  return exportResponse(data, `patient-record-${data.patient.openemrPid ?? id}`);
}
