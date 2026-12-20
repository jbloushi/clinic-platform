import type { BookingHold } from '@prisma/client';
import { prisma } from '@/lib/db';
import { mergePolicies, type EffectivePolicy, type PolicyRow } from './policy-rules';

export * from './policy-rules';

export type PolicyContext = { branchId?: string | null; departmentId?: string | null; serviceId?: string | null };

/** The effective policy for a booking context — clinic default plus any overrides. */
export async function resolvePolicy(ctx: PolicyContext = {}): Promise<EffectivePolicy> {
  const or: { scope: 'CLINIC' | 'BRANCH' | 'DEPARTMENT' | 'SERVICE'; scopeId?: string | null }[] = [{ scope: 'CLINIC' }];
  if (ctx.branchId) or.push({ scope: 'BRANCH', scopeId: ctx.branchId });
  if (ctx.departmentId) or.push({ scope: 'DEPARTMENT', scopeId: ctx.departmentId });
  if (ctx.serviceId) or.push({ scope: 'SERVICE', scopeId: ctx.serviceId });
  const rows = await prisma.bookingPolicy.findMany({ where: { active: true, OR: or } });
  return mergePolicies(rows as unknown as PolicyRow[]);
}

/** Policy context of an existing booking; the department comes from the offering it used. */
export async function policyForHold(hold: Pick<BookingHold, 'branchId' | 'serviceId' | 'practitionerOfferingId'>): Promise<EffectivePolicy> {
  const offering = hold.practitionerOfferingId
    ? await prisma.practitionerOffering.findUnique({ where: { id: hold.practitionerOfferingId }, select: { departmentId: true } })
    : null;
  return resolvePolicy({ branchId: hold.branchId, serviceId: hold.serviceId, departmentId: offering?.departmentId });
}

/** How many times this booking has already been moved (length of its reschedule chain). */
export async function countReschedules(hold: Pick<BookingHold, 'rescheduledFromBookingId'>): Promise<number> {
  let count = 0;
  let previousId = hold.rescheduledFromBookingId;
  while (previousId && count < 50) {
    count += 1;
    const previous = await prisma.bookingHold.findUnique({ where: { id: previousId }, select: { rescheduledFromBookingId: true } });
    previousId = previous?.rescheduledFromBookingId ?? null;
  }
  return count;
}
