import { NextRequest, NextResponse } from 'next/server';
import { requireStaff } from '@/lib/auth/guards';
import { dataProviderKind } from '@/lib/env';
import { canOpenChart, logChartAccess } from '@/lib/clinical/access';
import { addInput, changeInput, vitalsInput } from '@/lib/clinical/chart-entry-core';
import { addChartItem, addVitals, changeChartItem } from '@/lib/clinical/chart-entry';

/**
 * Chart entry: allergies, problems, medications and vitals.
 *
 * Only a doctor treating the patient (or an admin) may change a chart, the
 * same rule as opening it. Every change is written to the chart access log
 * first; if the log can't be written, nothing is changed.
 */
async function authorise(id: string) {
  const staff = await requireStaff(['doctor', 'admin']);
  if (dataProviderKind !== 'database') return { error: NextResponse.json({ error: 'not_supported' }, { status: 501 }) } as const;
  if (!(await canOpenChart(staff, id))) {
    await logChartAccess(staff, id, 'access_denied', 'chart entry');
    return { error: NextResponse.json({ error: 'forbidden' }, { status: 403 }) } as const;
  }
  return { staff } as const;
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auth = await authorise(id);
  if ('error' in auth) return auth.error;

  const body = await req.json().catch(() => ({}));
  const isVitals = (body as { kind?: string })?.kind === 'vitals';
  const parsed = isVitals ? vitalsInput.safeParse(body) : addInput.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'invalid_input', message: parsed.error.issues[0]?.message ?? 'Check the entry' }, { status: 400 });
  }

  try {
    const label = parsed.data.kind === 'vitals' ? await logThen(auth.staff, id, 'vitals', () => addVitals(id, parsed.data as never))
      : await logThen(auth.staff, id, parsed.data.kind, () => addChartItem(id, parsed.data as never));
    return NextResponse.json({ ok: true, added: label });
  } catch (e: any) {
    return NextResponse.json({ error: 'not_saved', message: e?.message ?? 'Could not save' }, { status: 409 });
  }
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auth = await authorise(id);
  if ('error' in auth) return auth.error;

  const parsed = changeInput.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'invalid_input' }, { status: 400 });

  await logChartAccess(auth.staff, id, 'edit_chart', `${parsed.data.kind} ${parsed.data.action} ${parsed.data.itemId}`);
  const changed = await changeChartItem(id, parsed.data);
  if (!changed) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  return NextResponse.json({ ok: true, changed });
}

async function logThen(
  staff: Parameters<typeof logChartAccess>[0],
  patientId: string,
  what: string,
  write: () => Promise<string>,
): Promise<string> {
  // Recorded before the write: an entry that can't be logged isn't made.
  await logChartAccess(staff, patientId, 'edit_chart', `add ${what}`);
  return write();
}
