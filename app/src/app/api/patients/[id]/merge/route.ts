import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireStaff } from '@/lib/auth/guards';
import { dataProviderKind } from '@/lib/env';
import { logChartAccess } from '@/lib/clinical/access';
import { mergePatients, previewMerge } from '@/lib/clinical/merge';

const bodySchema = z.object({
  /** The duplicate's medical record number (what staff read from the screen). */
  sourceMrn: z.coerce.number().int().positive(),
  confirm: z.boolean().default(false),
});

/**
 * Merge a duplicate patient record into this one (`[id]` is the record to keep).
 * Admin only. Without `confirm` it only previews what would move.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const staff = await requireStaff(['admin']);
  const { id } = await params;
  if (dataProviderKind !== 'database') return NextResponse.json({ error: 'not_supported' }, { status: 501 });
  const parsed = bodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'invalid_input' }, { status: 400 });

  const source = await prisma.emrPatient.findUnique({ where: { mrn: parsed.data.sourceMrn }, select: { id: true } });
  if (!source) return NextResponse.json({ error: 'not_found' }, { status: 404 });

  const result = parsed.data.confirm ? await mergePatients(id, source.id) : await previewMerge(id, source.id);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.error === 'not_found' ? 404 : 409 });

  if (parsed.data.confirm) {
    await logChartAccess(staff, id, 'merge_patients', `merged MRN ${result.source.mrn} into MRN ${result.target.mrn}`);
    await prisma.auditLog.create({
      data: {
        actor: `staff:${staff.id}`,
        action: 'patient.merged',
        target: id,
        metadata: JSON.stringify({ sourceId: result.source.id, sourceMrn: result.source.mrn, counts: result.counts }),
      },
    });
  }
  return NextResponse.json({ ...result, merged: parsed.data.confirm });
}
