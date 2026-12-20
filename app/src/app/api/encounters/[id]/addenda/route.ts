import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireStaff } from '@/lib/auth/guards';
import { getDataProvider } from '@/lib/data';
import { canOpenChart, logChartAccess } from '@/lib/clinical/access';

const bodySchema = z.object({ text: z.string().trim().min(1).max(4000) });

/** Add a dated addendum to a signed visit. The original note is never changed. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const staff = await requireStaff(['doctor', 'admin']);
  const { id } = await params;
  const parsed = bodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'invalid_input' }, { status: 400 });

  const dp = getDataProvider();
  if (!dp.addEncounterAddendum) return NextResponse.json({ error: 'not_supported' }, { status: 501 });

  // The visit tells us whose chart this is; the same access rule as opening the chart applies.
  const encounter = (await dp.getEncounters({ id }))[0];
  if (!encounter) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  if (!(await canOpenChart(staff, encounter.patientId))) {
    await logChartAccess(staff, encounter.patientId, 'access_denied', `addendum on visit ${id}`);
    return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  }

  const created = await dp.addEncounterAddendum(id, {
    text: parsed.data.text,
    authorId: staff.id,
    authorName: `${staff.firstName} ${staff.lastName}`.trim(),
  });
  await logChartAccess(staff, encounter.patientId, 'add_addendum', `visit ${id}`);
  return NextResponse.json({ ok: true, id: created.id });
}
