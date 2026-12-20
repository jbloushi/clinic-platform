import Link from 'next/link';
import { Card, CardContent } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { PageHeader } from '@/components/domain/page-header';
import { EmptyState } from '@/components/domain/states';
import { prisma } from '@/lib/db';
import { requireStaff } from '@/lib/auth/guards';
import { getDataProvider } from '@/lib/data';
import { formatDateTime } from '@/lib/utils';

export const dynamic = 'force-dynamic';

const LABEL: Record<string, string> = {
  view_chart: 'Opened chart',
  view_demographics: 'Viewed details',
  sign_visit: 'Signed visit',
  add_addendum: 'Added addendum',
  access_denied: 'Access denied',
};

/** Who opened which patient's chart, newest first. Admin only. */
export default async function ChartAccessPage({ searchParams }: { searchParams: Promise<{ patient?: string }> }) {
  await requireStaff(['admin']);
  const { patient } = await searchParams;
  const rows = await prisma.chartAccessLog.findMany({
    where: patient ? { patientId: patient } : {},
    orderBy: { createdAt: 'desc' },
    take: 200,
  });

  // Names for the patient ids on screen (best effort; the id is shown if the lookup fails).
  const dp = getDataProvider();
  const names = new Map<string, string>();
  await Promise.all(
    [...new Set(rows.map((r) => r.patientId))].map(async (id) => {
      const p = await dp.getPatientById(id).catch(() => null);
      if (p) names.set(id, `${p.firstName} ${p.lastName}`.trim());
    }),
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Chart access log"
        description={
          patient
            ? `Showing access to one patient. `
            : 'Every time a chart or patient record is opened, signed or amended — and every refused attempt.'
        }
        actions={patient ? <Link href="/ops/chart-access" className="text-sm font-semibold text-primary hover:underline">Show everyone</Link> : undefined}
      />
      <Card>
        <CardContent className="p-0">
          {rows.length === 0 ? (
            <EmptyState title="Nothing logged yet" description="Entries appear as staff open charts." />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>When</TableHead>
                  <TableHead>Staff</TableHead>
                  <TableHead>Action</TableHead>
                  <TableHead>Patient</TableHead>
                  <TableHead>Detail</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="whitespace-nowrap">{formatDateTime(r.createdAt.toISOString())}</TableCell>
                    <TableCell>
                      {r.staffName} <span className="text-xs text-muted-foreground">({r.role})</span>
                    </TableCell>
                    <TableCell>
                      <Badge variant={r.action === 'access_denied' ? 'destructive' : 'secondary'}>{LABEL[r.action] ?? r.action}</Badge>
                    </TableCell>
                    <TableCell>
                      <Link href={`/ops/chart-access?patient=${r.patientId}`} className="hover:underline">
                        {names.get(r.patientId) ?? r.patientId}
                      </Link>
                    </TableCell>
                    <TableCell className="text-muted-foreground">{r.detail ?? '—'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
