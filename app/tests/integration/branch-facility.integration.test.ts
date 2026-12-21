import { afterAll, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/db';
import { ensureBranchFacility } from '@/lib/data/branch-facility';

/** A branch gets its own clinic location automatically; nobody links one by hand. */

const slug = `test-branch-facility-${Date.now()}`;
let branchId: string;

afterAll(async () => {
  if (branchId) await prisma.branch.deleteMany({ where: { id: branchId } });
});

describe('ensureBranchFacility', () => {
  it('creates a location for a branch that has none, once', async () => {
    const branch = await prisma.branch.create({
      data: { slug, nameEn: 'Auto Facility Branch', nameAr: 'فرع تجريبي', areaEn: 'Salmiya', areaAr: 'السالمية', published: false },
    });
    branchId = branch.id;
    expect(branch.openemrFacilityId).toBeNull();

    const first = await ensureBranchFacility(branch.id);
    expect(first).toEqual(expect.any(Number));
    expect((await prisma.branch.findUniqueOrThrow({ where: { id: branch.id } })).openemrFacilityId).toBe(first);

    // Asking again keeps the same location rather than making another.
    expect(await ensureBranchFacility(branch.id)).toBe(first);
  });

  it('returns null for a branch that does not exist', async () => {
    expect(await ensureBranchFacility('does-not-exist')).toBeNull();
  });
});
