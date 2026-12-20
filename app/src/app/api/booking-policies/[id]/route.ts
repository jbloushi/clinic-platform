import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { requireStaff } from '@/lib/auth/guards';
import { policyData, updateOverrideSchema } from '@/lib/booking/policy-schema';

/** Edit an override: change values, set a field back to "inherit" (null), pause or annotate it. */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const staff = await requireStaff(['admin']);
  const { id } = await params;
  const existing = await prisma.bookingPolicy.findUnique({ where: { id } });
  if (!existing) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  if (existing.scope === 'CLINIC') return NextResponse.json({ error: 'use_clinic_endpoint' }, { status: 400 });

  const parsed = updateOverrideSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'invalid_input', details: parsed.error.flatten() }, { status: 400 });

  const row = await prisma.bookingPolicy.update({
    where: { id },
    data: {
      ...(policyData(parsed.data) as object),
      ...(parsed.data.note !== undefined ? { note: parsed.data.note } : {}),
      ...(parsed.data.active !== undefined ? { active: parsed.data.active } : {}),
      updatedBy: `staff:${staff.id}`,
    } as Prisma.BookingPolicyUncheckedUpdateInput,
  });
  await prisma.auditLog
    .create({ data: { actor: `staff:${staff.id}`, action: 'booking_policy.override_updated', target: id, metadata: JSON.stringify(parsed.data) } })
    .catch(() => undefined);
  return NextResponse.json({ ok: true, row });
}

/** Remove an override; the scope falls back to broader rules. The clinic default can't be deleted. */
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const staff = await requireStaff(['admin']);
  const { id } = await params;
  const existing = await prisma.bookingPolicy.findUnique({ where: { id } });
  if (!existing) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  if (existing.scope === 'CLINIC') return NextResponse.json({ error: 'cannot_delete_clinic_default' }, { status: 400 });
  await prisma.bookingPolicy.delete({ where: { id } });
  await prisma.auditLog
    .create({ data: { actor: `staff:${staff.id}`, action: 'booking_policy.override_deleted', target: id, metadata: JSON.stringify(existing) } })
    .catch(() => undefined);
  return NextResponse.json({ ok: true });
}
