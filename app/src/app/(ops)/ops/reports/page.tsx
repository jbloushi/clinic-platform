import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { PageHeader } from '@/components/domain/page-header';
import { EmptyState } from '@/components/domain/states';
import { requireStaff } from '@/lib/auth/guards';
import { loadReport, reportRange } from '@/lib/reports/load';
import { clinicTodayKey } from '@/lib/clinic-time';
import { formatCurrency } from '@/lib/utils';
import type { VisitCounts } from '@/lib/reports/summary';
import { noShowRate } from '@/lib/reports/summary';

export const dynamic = 'force-dynamic';

const pct = (r: number | null) => (r === null ? '—' : `${Math.round(r * 1000) / 10}%`);

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  await requireStaff(['admin', 'finance']);
  const sp = await searchParams;
  const range = reportRange(sp.from, sp.to);
  const report = await loadReport(range);
  const t = report.visits.totals;
  const qs = `from=${range.from}&to=${range.to}`;

  return (
    <div className="space-y-6">
      <PageHeader title="Reports" description="Visits, no-shows and money for a period." />

      <form className="flex flex-wrap items-end gap-3" role="search">
        <label className="space-y-1 text-xs font-medium text-muted-foreground">
          From
          <input type="date" name="from" defaultValue={range.from} max={clinicTodayKey()} className="block h-11 rounded-md border border-input bg-background px-3 text-sm" />
        </label>
        <label className="space-y-1 text-xs font-medium text-muted-foreground">
          To
          <input type="date" name="to" defaultValue={range.to} className="block h-11 rounded-md border border-input bg-background px-3 text-sm" />
        </label>
        <Button type="submit" className="min-h-[44px]">Show</Button>
        <span className="flex flex-wrap gap-2">
          <Button asChild variant="outline" className="min-h-[44px]"><a href={`/api/reports/export?${qs}&kind=doctors`}>Download by doctor (CSV)</a></Button>
          <Button asChild variant="outline" className="min-h-[44px]"><a href={`/api/reports/export?${qs}&kind=days`}>Download by day (CSV)</a></Button>
        </span>
      </form>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Visits" value={String(t.total)} note={`${t.completed} completed · ${t.confirmed} upcoming`} />
        <Stat label="No-show rate" value={pct(report.noShowRate)} note={`${t.noShow} missed of ${t.completed + t.noShow} visits that are over`} />
        <Stat label="Collected" value={formatCurrency(report.money.collectedMinor)} note={`${formatCurrency(report.money.onlineMinor)} online · ${formatCurrency(report.money.cashMinor)} cash`} />
        <Stat label="Refunded" value={formatCurrency(report.money.refundedMinor)} note="Returned to patients" />
      </div>
      <p className="text-xs text-muted-foreground">
        Money counts payments made in the period, minus anything returned on them. Cancelled visits are counted but not in the no-show rate.
      </p>

      <Card>
        <CardHeader><CardTitle className="text-base">By doctor</CardTitle></CardHeader>
        <CardContent className="p-0">
          {report.visits.byDoctor.length === 0 ? (
            <EmptyState title="No visits in this period" />
          ) : (
            <CountsTable first="Doctor" rows={report.visits.byDoctor.map((d) => ({ label: report.doctorName(d.practitionerId), counts: d.counts }))} />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">By day</CardTitle></CardHeader>
        <CardContent className="p-0">
          {report.visits.byDay.length === 0 ? (
            <EmptyState title="No visits in this period" />
          ) : (
            <CountsTable first="Day" rows={report.visits.byDay.map((d) => ({ label: d.day, counts: d.counts }))} />
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function Stat({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <Card>
      <CardContent className="pt-6">
        <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
        <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
        <p className="mt-1 text-xs text-muted-foreground">{note}</p>
      </CardContent>
    </Card>
  );
}

function CountsTable({ first, rows }: { first: string; rows: { label: string; counts: VisitCounts }[] }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{first}</TableHead>
          <TableHead className="text-right">Visits</TableHead>
          <TableHead className="text-right">Completed</TableHead>
          <TableHead className="text-right">Cancelled</TableHead>
          <TableHead className="text-right">No-show</TableHead>
          <TableHead className="text-right">No-show rate</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => (
          <TableRow key={r.label}>
            <TableCell className="font-medium">{r.label}</TableCell>
            <TableCell className="text-right tabular-nums">{r.counts.total}</TableCell>
            <TableCell className="text-right tabular-nums">{r.counts.completed}</TableCell>
            <TableCell className="text-right tabular-nums">{r.counts.cancelled}</TableCell>
            <TableCell className="text-right tabular-nums">{r.counts.noShow}</TableCell>
            <TableCell className="text-right tabular-nums">{pct(noShowRate(r.counts))}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
