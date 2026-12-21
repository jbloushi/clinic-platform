import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireStaff } from '@/lib/auth/guards';
import { getDataProvider } from '@/lib/data';
import { canOpenChart, logChartAccess } from '@/lib/clinical/access';
import { saveOrders } from '@/lib/clinical/orders';

const bodySchema = z.object({
  patientId: z.string().min(1),
  chiefComplaint: z.string().optional().default(''),
  note: z.string().optional().default(''),
  prescription: z.object({ drug: z.string(), dosage: z.string().optional() }).nullable().optional(),
  orders: z.array(z.object({ type: z.string(), text: z.string() })).default([]),
  /** Prescriptions after the first; the first travels in `prescription`. */
  extraPrescriptions: z.array(z.object({ drug: z.string(), dosage: z.string().optional() })).default([]),
});

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const staff = await requireStaff(['doctor', 'admin']);
  const { id: appointmentId } = await params;
  const parsed = bodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'invalid_input' }, { status: 400 });

  // A doctor signs only for patients they are treating.
  if (!(await canOpenChart(staff, parsed.data.patientId))) {
    await logChartAccess(staff, parsed.data.patientId, 'access_denied', `sign on appointment ${appointmentId}`);
    return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  }

  // Audit first, unconditionally. Whatever happens downstream, the record that
  // this clinician signed this note at this time must exist.
  await prisma.auditLog.create({
    data: {
      actor: `staff:${staff.id}`,
      action: 'encounter.signed',
      target: appointmentId,
      metadata: JSON.stringify(parsed.data),
    },
  });

  // Persist the encounter into the medical record. A signed note that lives
  // only in our audit log isn't in the patient's chart, which is where the next
  // clinician will look for it — so a failure here is reported rather than
  // swallowed, even though the note is already durably recorded above.
  let emrWarning: string | undefined;
  let encounterId: string | undefined;
  try {
    const written = await getDataProvider().createEncounter({
      patientId: parsed.data.patientId,
      practitionerId: staff.practitionerId,
      appointmentId,
      chiefComplaint: parsed.data.chiefComplaint,
      note: parsed.data.note,
      prescription: parsed.data.prescription ?? undefined,
      additionalPrescriptions: parsed.data.extraPrescriptions,
      signedBy: `staff:${staff.id}`,
    });
    encounterId = written.id;
  } catch (e: any) {
    emrWarning = `encounter_not_written: ${e?.message ?? e}`;
  }

  // Everything the clinician ordered is kept: labs, imaging, follow-ups and every
  // prescription. This runs even when the chart write above failed, so an order is
  // never lost because of it, and anything we couldn't keep is reported back.
  let ordersWarning: string | undefined;
  try {
    const rxOrders = [
      ...(parsed.data.prescription?.drug ? [parsed.data.prescription] : []),
      ...parsed.data.extraPrescriptions,
    ].map((p) => ({ type: 'prescription', text: p.dosage ? `${p.drug} — ${p.dosage}` : p.drug }));
    const result = await saveOrders({
      patientId: parsed.data.patientId,
      encounterId,
      appointmentId,
      staff,
      orders: [...parsed.data.orders.filter((o) => o.type !== 'prescription'), ...rxOrders],
    });
    if (result.rejected.length) ordersWarning = `orders_not_kept: ${result.rejected.join('; ')}`;
  } catch (e: any) {
    ordersWarning = `orders_not_saved: ${e?.message ?? e}`;
  }

  // Best-effort: mark the appointment completed. The note is what
  // matters clinically, and a stale status is correctable from the calendar.
  try {
    await getDataProvider().updateAppointmentStatus(appointmentId, 'completed');
  } catch {
    /* leave the status alone rather than failing the sign */
  }

  // The note is signed; the working copy is no longer needed anywhere.
  await prisma.consultDraft.deleteMany({ where: { appointmentId } }).catch(() => undefined);

  await logChartAccess(staff, parsed.data.patientId, 'sign_visit', `appointment ${appointmentId}`).catch(() => undefined);
  return NextResponse.json({ ok: true, warning: emrWarning, ordersWarning });
}
