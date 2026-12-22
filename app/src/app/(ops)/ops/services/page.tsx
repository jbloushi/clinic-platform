import { revalidatePath } from 'next/cache';
import { ConfirmToggle } from '@/components/domain/confirm-toggle';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { PageHeader } from '@/components/domain/page-header';
import { EmptyState } from '@/components/domain/states';
import { prisma } from '@/lib/db';
import { requireStaff } from '@/lib/auth/guards';
import { getDataProvider } from '@/lib/data';
import { getServiceSpecialistUuids } from '@/lib/data/platform-repo';
import { formatCurrency } from '@/lib/utils';
import { NewServiceDialog } from './new-service-dialog';
import { EditSpecialistsDialog, type SpecialistOption } from './edit-specialists-dialog';
import { EditServiceDialog } from './edit-service-dialog';
import { DeleteServiceButton } from './delete-service-button';

export const dynamic = 'force-dynamic';

async function toggleActive(id: string, active: boolean) {
  'use server';
  await requireStaff(['admin']);
  await prisma.service.update({ where: { id }, data: { active } });
  revalidatePath('/ops/services');
}

async function toggleServiceSearch(id: string, showInServiceSearch: boolean) {
  'use server';
  await requireStaff(['admin']);
  await prisma.service.update({ where: { id }, data: { showInServiceSearch } });
  revalidatePath('/ops/services');
}

export default async function ServicesPage() {
  // Everyone on the operations team can see the services; only administrators can change them.
  const isAdmin = (await requireStaff()).role === 'admin';
  const services = await prisma.service.findMany({
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    include: { department: { select: { id: true, nameEn: true } } },
  });

  const dp = getDataProvider();
  const [specialists, assignments, departments] = await Promise.all([
    dp.getPractitioners({ activeOnly: true }).catch(() => []),
    Promise.all(services.map((s) => getServiceSpecialistUuids(s.id))),
    prisma.department.findMany({
      orderBy: [{ sortOrder: 'asc' }, { nameEn: 'asc' }],
      select: { id: true, nameEn: true },
    }),
  ]);
  const specialistOptions: SpecialistOption[] = specialists.map((sp) => ({
    uuid: sp.id,
    name: `${sp.title} ${sp.firstName} ${sp.lastName}`.trim(),
    specialty: sp.specialty,
  }));
  const specialistNameByUuid = new Map(specialistOptions.map((sp) => [sp.uuid, sp.name]));
  const assignedUuidsByService = new Map(services.map((s, i) => [s.id, assignments[i]]));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Services"
        description="Visit types and procedures with their durations and fees. Used by booking and billing."
        actions={isAdmin ? <NewServiceDialog /> : undefined}
      />
      {services.length === 0 ? (
        <Card>
          <CardContent className="p-0">
            <EmptyState
              title="No services yet"
              description="Add consultation types so patients can choose what to book."
              action={isAdmin ? <NewServiceDialog /> : undefined}
            />
          </CardContent>
        </Card>
      ) : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="min-w-[10rem]">Name</TableHead>
                <TableHead>Department</TableHead>
                <TableHead>Duration</TableHead>
                <TableHead>Fee</TableHead>
                <TableHead>Assigned to</TableHead>
                <TableHead>Visibility</TableHead>
                <TableHead>Status</TableHead>
                {isAdmin && <TableHead className="text-right">Actions</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {services.map((s) => {
                const assignedUuids = assignedUuidsByService.get(s.id) ?? [];
                return (
                  <TableRow key={s.id}>
                    <TableCell>
                      <div className="font-medium">{s.name}</div>
                      {s.nameAr && (
                        <div className="text-xs text-muted-foreground" dir="rtl">
                          {s.nameAr}
                        </div>
                      )}
                      <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                        /{s.slug}
                      </div>
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {s.department ? (
                        <span className="text-xs">{s.department.nameEn}</span>
                      ) : (
                        <span className="text-xs italic">Uncategorised</span>
                      )}
                    </TableCell>
                    <TableCell className="text-muted-foreground">{s.durationMinutes} min</TableCell>
                    <TableCell>{formatCurrency(s.priceMinor, s.currency)}</TableCell>
                    <TableCell className="text-muted-foreground">
                      {assignedUuids.length === 0 ? (
                        <span className="italic">Any specialist</span>
                      ) : (
                        <span title={assignedUuids.map((u) => specialistNameByUuid.get(u) ?? u).join(', ')}>
                          {assignedUuids.length} specialist{assignedUuids.length === 1 ? '' : 's'}
                        </span>
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        {s.showInServiceSearch ? (
                          <Badge variant="secondary">In search</Badge>
                        ) : (
                          <Badge variant="outline">Doctor-only</Badge>
                        )}
                        {s.publishedOnWeb && <Badge variant="secondary">On website</Badge>}
                        {s.requiresApproval && <Badge variant="outline">Needs approval</Badge>}
                      </div>
                    </TableCell>
                    <TableCell>
                      {s.active ? (
                        <Badge variant="secondary">Active</Badge>
                      ) : (
                        <Badge variant="outline">Inactive</Badge>
                      )}
                    </TableCell>
                    {isAdmin && (
                    <TableCell className="text-right">
                      {/* Wraps to two rows so the table fits a laptop screen instead of scrolling sideways. */}
                      <div className="ms-auto flex max-w-[15rem] flex-wrap items-center justify-end gap-1">
                        <EditSpecialistsDialog
                          serviceId={s.id}
                          serviceName={s.name}
                          allSpecialists={specialistOptions}
                          selectedUuids={assignedUuids}
                        />
                        <EditServiceDialog service={s} departments={departments} />
                        <form action={async () => { 'use server'; await toggleServiceSearch(s.id, !s.showInServiceSearch); }}>
                          <Button type="submit" size="sm" variant="ghost">
                            {s.showInServiceSearch ? 'Hide from search' : 'Show in search'}
                          </Button>
                        </form>
                        <ConfirmToggle
                          action={async () => { 'use server'; await toggleActive(s.id, !s.active); }}
                          label={s.active ? 'Deactivate' : 'Activate'}
                          confirm={s.active}
                          title={`Deactivate ${s.name}?`}
                          description="Patients will no longer be able to book this service. Existing appointments are not cancelled. You can activate it again at any time."
                          confirmLabel="Deactivate"
                        />
                        <DeleteServiceButton serviceId={s.id} serviceName={s.name} />
                      </div>
                    </TableCell>
                    )}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Card>
      )}
    </div>
  );
}
