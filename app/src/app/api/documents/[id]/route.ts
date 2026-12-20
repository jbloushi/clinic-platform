import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { getSession } from '@/lib/auth/session';
import { canOpenChart, logChartAccess } from '@/lib/clinical/access';
import { readDocumentFile } from '@/lib/clinical/documents';

/**
 * Download a chart document. Allowed for the patient it belongs to (signed in),
 * an admin, or the doctor treating that patient; staff views are logged.
 */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await getSession();
  const doc = await prisma.emrDocument.findUnique({ where: { id } });
  if (!doc) return NextResponse.json({ error: 'not_found' }, { status: 404 });

  let allowed = false;
  if (session.staff) {
    allowed = await canOpenChart(session.staff, doc.patientId);
    await logChartAccess(session.staff, doc.patientId, allowed ? 'view_document' : 'access_denied', `document ${id}`);
  } else if (session.patient) {
    const identity = await prisma.patientIdentity.findUnique({ where: { id: session.patient.id }, select: { openemrPatientUuid: true } });
    allowed = identity?.openemrPatientUuid === doc.patientId;
  }
  if (!allowed) return NextResponse.json({ error: 'forbidden' }, { status: 403 });

  const bytes = await readDocumentFile(doc.storagePath);
  if (!bytes) return NextResponse.json({ error: 'file_missing' }, { status: 404 });

  const safeName = (doc.originalName ?? 'document').replace(/[^\w.\- ]+/g, '_');
  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      'Content-Type': doc.mimeType ?? 'application/octet-stream',
      'Content-Disposition': `attachment; filename="${safeName}"`,
      'Content-Length': String(bytes.length),
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    },
  });
}
