import { prisma } from '@/lib/db';
import { getDataProvider } from '@/lib/data';
import { listBranches, listDepartments } from '@/lib/data/reference-repo';
import type { Practitioner } from '@/lib/data/types';
import type { Catalog } from './parser';

export type BranchRow = { id: string; slug: string; nameEn: string; nameAr: string; areaEn: string; areaAr: string };
export type DepartmentRow = { id: string; slug: string; nameEn: string; nameAr: string; chatwootTeamId: number | null };

export type AssistantCatalog = {
  /** What the parser/model sees. */
  catalog: Catalog;
  branches: BranchRow[];
  departments: DepartmentRow[];
  doctors: Practitioner[];
};

/** Published branches and departments, and the active doctors, as the assistant sees them. */
export async function loadAssistantCatalog(): Promise<AssistantCatalog> {
  const [branches, departments, doctors] = await Promise.all([
    listBranches({ publishedOnly: true }),
    listDepartments({ publishedOnly: true }),
    getDataProvider().getPractitioners({ activeOnly: true }),
  ]);
  const branchRows: BranchRow[] = branches.map((b) => ({ id: b.id, slug: b.slug, nameEn: b.nameEn, nameAr: b.nameAr, areaEn: b.areaEn, areaAr: b.areaAr }));
  const departmentRows: DepartmentRow[] = departments.map((d) => ({ id: d.id, slug: d.slug, nameEn: d.nameEn, nameAr: d.nameAr, chatwootTeamId: d.chatwootTeamId }));
  return {
    catalog: {
      branches: branchRows.map(({ slug, nameEn, nameAr }) => ({ slug, nameEn, nameAr })),
      departments: departmentRows.map(({ slug, nameEn, nameAr }) => ({ slug, nameEn, nameAr })),
      doctors: doctors.map((d) => ({ id: d.id, firstName: d.firstName, lastName: d.lastName })),
    },
    branches: branchRows,
    departments: departmentRows,
    doctors,
  };
}

export async function findIdentity(mobile: string) {
  return prisma.patientIdentity.findUnique({ where: { mobile } });
}
