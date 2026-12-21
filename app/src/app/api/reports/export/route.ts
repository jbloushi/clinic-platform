import { NextRequest, NextResponse } from 'next/server';
import { requireStaff } from '@/lib/auth/guards';
import { loadReport, reportRange } from '@/lib/reports/load';
import { noShowRate, toCsv } from '@/lib/reports/summary';

/** CSV of the report, in counts only (no patient names). Admins and finance. */
export async function GET(req: NextRequest) {
  await requireStaff(['admin', 'finance']);
  const url = new URL(req.url);
  const range = reportRange(url.searchParams.get('from') ?? undefined, url.searchParams.get('to') ?? undefined);
  const kind = url.searchParams.get('kind') === 'days' ? 'days' : 'doctors';
  const report = await loadReport(range);

  const header = [kind === 'days' ? 'Day' : 'Doctor', 'Visits', 'Confirmed', 'Completed', 'Cancelled', 'No-show', 'No-show rate %'];
  const row = (label: string, c: (typeof report.visits.totals)) => {
    const rate = noShowRate(c);
    return [label, c.total, c.confirmed, c.completed, c.cancelled, c.noShow, rate === null ? '' : Math.round(rate * 1000) / 10];
  };
  const rows =
    kind === 'days'
      ? report.visits.byDay.map((d) => row(d.day, d.counts))
      : report.visits.byDoctor.map((d) => row(report.doctorName(d.practitionerId), d.counts));

  return new NextResponse(toCsv(header, rows), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="visits-by-${kind}-${range.from}-to-${range.to}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
}
