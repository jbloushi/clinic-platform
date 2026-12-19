import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { requireStaff } from '@/lib/auth/guards';
import { clinicPolicySchema, createOverrideSchema, policyData } from '@/lib/booking/policy-schema';
import { DEFAULT_POLICY } from '@/lib/booking/policy-rules';

/** Every policy row: the clinic default first, then overrides. */
export async function GET() {
  await requireStaff(['admin', 'reception']);
  const rows = await prisma.bookingPolicy.findMany({ orderBy: [{ scope: 'asc' }, { createdAt: 'asc' }] });
  return NextResponse.json({ rows });
}

/** Replace the clinic-wide defaults (every field required). */
export async function PUT(req: NextRequest) {
  const staff = await requireStaff(['admin']);
  const parsed = clinicPolicySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'invalid_input', details: parsed.error.flatten() }, { status: 400 });

  const data = { ...policyData(parsed.data), updatedBy: `staff:${staff.id}` } as Prisma.BookingPolicyUncheckedUpdateInput;
  const existing = await prisma.bookingPolicy.findFirst({ where: { scope: 'CLINIC' } });
  const row = existing
    ? await prisma.bookingPolicy.update({ where: { id: existing.id }, data })
    : await prisma.bookingPolicy.create({
        data: { ...DEFAULT_POLICY, ...(data as object), scope: 'CLINIC', scopeId: null } as Prisma.BookingPolicyUncheckedCreateInput,
      });
  await audit(staff.id, 'booking_policy.clinic_updated', row.id, parsed.data);
  return NextResponse.json({ ok: true, row });
}

/** Add an override for one branch, department or service. */
export async function POST(req: NextRequest) {
  const staff = await requireStaff(['admin']);
  const parsed = createOverrideSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'invalid_input', details: parsed.error.flatten() }, { status: 400 });

  const { scope, scopeId, note, active } = parsed.data;
  const targetExists =
    scope === 'BRANCH'
      ? await prisma.branch.count({ where: { id: scopeId } })
      : scope === 'DEPARTMENT'
        ? await prisma.department.count({ where: { id: scopeId } })
        : await prisma.service.count({ where: { id: scopeId } });
  if (!targetExists) return NextResponse.json({ error: 'unknown_target' }, { status: 400 });

  try {
    const row = await prisma.bookingPolicy.create({
      data: {
        ...(policyData(parsed.data) as object),
        scope,
        scopeId,
        note: note ?? null,
        active: active ?? true,
        updatedBy: `staff:${staff.id}`,
      } as Prisma.BookingPolicyUncheckedCreateInput,
    });
    await audit(staff.id, 'booking_policy.override_created', row.id, parsed.data);
    return NextResponse.json({ ok: true, row });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      return NextResponse.json({ error: 'override_exists' }, { status: 409 });
    }
    throw e;
  }
}

async function audit(staffId: string, action: string, target: string, metadata: unknown) {
  await prisma.auditLog
    .create({ data: { actor: `staff:${staffId}`, action, target, metadata: JSON.stringify(metadata) } })
    .catch(() => undefined);
}
