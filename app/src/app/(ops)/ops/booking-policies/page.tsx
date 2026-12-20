import { PageHeader } from '@/components/domain/page-header';
import { requireStaff } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';
import { DEFAULT_POLICY, POLICY_FIELDS, mergePolicies, type PolicyRow, type PolicyRules } from '@/lib/booking/policy-rules';
import { PolicyEditor, type OverrideView, type Target } from './policy-editor';

export const dynamic = 'force-dynamic';

export default async function BookingPoliciesPage() {
  const staff = await requireStaff(['admin', 'reception']);

  const [rows, branches, departments, services] = await Promise.all([
    prisma.bookingPolicy.findMany({ orderBy: [{ scope: 'asc' }, { createdAt: 'asc' }] }),
    prisma.branch.findMany({ select: { id: true, nameEn: true }, orderBy: { sortOrder: 'asc' } }),
    prisma.department.findMany({ select: { id: true, nameEn: true }, orderBy: { sortOrder: 'asc' } }),
    prisma.service.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
  ]);

  const clinicRow = rows.find((r) => r.scope === 'CLINIC');
  const clinic: PolicyRules = mergePolicies(clinicRow ? [clinicRow as unknown as PolicyRow] : []);

  const targets: Record<'BRANCH' | 'DEPARTMENT' | 'SERVICE', Target[]> = {
    BRANCH: branches.map((b) => ({ id: b.id, name: b.nameEn })),
    DEPARTMENT: departments.map((d) => ({ id: d.id, name: d.nameEn })),
    SERVICE: services.map((s) => ({ id: s.id, name: s.name })),
  };
  const nameOf = (scope: string, id: string | null) =>
    targets[scope as keyof typeof targets]?.find((t) => t.id === id)?.name ?? 'Unknown (deleted?)';

  const overrides: OverrideView[] = rows
    .filter((r) => r.scope !== 'CLINIC')
    .map((r) => ({
      id: r.id,
      scope: r.scope as OverrideView['scope'],
      scopeId: r.scopeId ?? '',
      targetName: nameOf(r.scope, r.scopeId),
      active: r.active,
      note: r.note,
      fields: Object.fromEntries(
        POLICY_FIELDS.map((f) => [f.key, (r as Record<string, unknown>)[f.key] ?? null]).filter(([, v]) => v !== null),
      ) as Partial<PolicyRules>,
    }));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Booking policies"
        description="The rules every booking follows — website and WhatsApp alike. Set clinic-wide defaults, then add an override only where a branch, department or service needs something different. Changes apply to the next booking immediately."
      />
      <PolicyEditor
        clinic={clinic}
        defaults={DEFAULT_POLICY}
        overrides={overrides}
        targets={targets}
        canEdit={staff.role === 'admin'}
      />
    </div>
  );
}
