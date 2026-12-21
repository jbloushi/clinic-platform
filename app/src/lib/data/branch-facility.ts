import { prisma } from '@/lib/db';
import { getDataProvider } from '@/lib/data';

/**
 * Make sure a branch has a clinic location record for its appointments.
 *
 * Appointments are filed against a location. Admins shouldn't have to create
 * one by hand and "link" it, so a branch gets its own the first time it needs
 * one (when it is created, and again before it is published). Returns the
 * location id, or null if one could not be created.
 */
export async function ensureBranchFacility(branchId: string): Promise<number | null> {
  const branch = await prisma.branch.findUnique({ where: { id: branchId } });
  if (!branch) return null;
  if (branch.openemrFacilityId != null) return branch.openemrFacilityId;

  try {
    const facility = await getDataProvider().createFacility({
      name: branch.nameEn,
      address: branch.addressLine ?? [branch.areaEn].filter(Boolean).join(', '),
      phone: branch.phone ?? undefined,
    });
    const id = Number(facility.id);
    if (!Number.isFinite(id)) return null;
    await prisma.branch.update({ where: { id: branchId }, data: { openemrFacilityId: id } });
    return id;
  } catch {
    return null;
  }
}
