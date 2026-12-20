import { NextRequest, NextResponse } from 'next/server';
import { requireStaff } from '@/lib/auth/guards';
import { dataProviderKind } from '@/lib/env';
import { canOpenChart, logChartAccess } from '@/lib/clinical/access';
import { MAX_DOCUMENT_BYTES, saveDocument } from '@/lib/clinical/documents';

/** Upload a PDF, JPEG or PNG to a patient's chart (database mode; the treating doctor or an admin). */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const staff = await requireStaff(['doctor', 'admin']);
  const { id } = await params;
  if (dataProviderKind !== 'database') return NextResponse.json({ error: 'not_supported' }, { status: 501 });
  if (!(await canOpenChart(staff, id))) {
    await logChartAccess(staff, id, 'access_denied', 'document upload');
    return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  }

  const form = await req.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof File)) return NextResponse.json({ error: 'file_required' }, { status: 400 });
  if (file.size > MAX_DOCUMENT_BYTES) return NextResponse.json({ error: 'too_large' }, { status: 413 });

  const result = await saveDocument({
    patientId: id,
    bytes: new Uint8Array(await file.arrayBuffer()),
    originalName: file.name,
    title: String(form?.get('title') ?? ''),
    category: String(form?.get('category') ?? ''),
    uploadedBy: staff.id,
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.error === 'patient_not_found' ? 404 : 400 });

  await logChartAccess(staff, id, 'upload_document', `document ${result.id}`);
  return NextResponse.json({ ok: true, id: result.id });
}
