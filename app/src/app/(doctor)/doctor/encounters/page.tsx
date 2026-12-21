import Link from 'next/link';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/domain/page-header';
import { EmptyState, ErrorState } from '@/components/domain/states';
import { getDataProvider } from '@/lib/data';
import { requireStaff } from '@/lib/auth/guards';
import { formatDateTime } from '@/lib/utils';

export const dynamic = 'force-dynamic';

/**
 * Signed consultations across this doctor's patients (an admin sees every doctor's).
 * Opening one goes to the patient's chart, which applies the care-relationship
 * rule and writes the chart access log, so listing here does not bypass either.
 */
export default async function ConsultationsPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const staff = await requireStaff(['doctor', 'admin']);
  const { q = '' } = await searchParams;
  const needle = q.trim().toLowerCase();
  const dp = getDataProvider();

  let rows: { id: string; patientId: string; patientName: string; date: string; reason?: string; note?: string; signed: boolean; addenda: number }[] = [];
  let error: string | null = null;
  try {
    const encounters = await dp.getEncounters(staff.role === 'admin' ? {} : { practitionerId: staff.practitionerId ?? '__none__' });
    const names = new Map<string, string>();
    await Promise.all(
      [...new Set(encounters.map((e) => e.patientId))].slice(0, 200).map(async (id) => {
        const p = await dp.getPatientById(id).catch(() => null);
        names.set(id, p ? `${p.firstName} ${p.lastName}`.trim() : 'Unknown patient');
      }),
    );
    rows = encounters
      .map((e) => ({
        id: e.id,
        patientId: e.patientId,
        patientName: names.get(e.patientId) ?? 'Unknown patient',
        date: e.date,
        reason: e.reason,
        note: e.note,
        signed: Boolean(e.signedAt),
        addenda: e.addenda?.length ?? 0,
      }))
      .filter((r) => !needle || `${r.patientName} ${r.reason ?? ''} ${r.note ?? ''}`.toLowerCase().includes(needle));
  } catch (e: any) {
    error = e?.message ?? 'Failed to load consultations';
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Consultations" description="Visits you have documented, newest first. Open one to see the patient's chart." />

      <form className="flex gap-2" role="search">
        <Input name="q" defaultValue={q} placeholder="Search by patient, reason or note" aria-label="Search consultations" className="h-11 max-w-md" />
        <Button type="submit" variant="outline" className="min-h-[44px]">
          Search
        </Button>
      </form>

      {error ? (
        <Card><ErrorState description={error} /></Card>
      ) : rows.length === 0 ? (
        <Card>
          <EmptyState title={needle ? 'No consultations match' : 'No consultations yet'} description={needle ? 'Try a different name or word.' : 'Signed visits appear here.'} />
        </Card>
      ) : (
        <Card>
          <ul className="divide-y">
            {rows.map((r) => (
              <li key={r.id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 p-4">
                <div className="min-w-[12rem] flex-1">
                  <Link href={`/doctor/patients/${r.patientId}`} className="font-medium hover:underline">
                    {r.patientName}
                  </Link>
                  <p className="mt-0.5 break-words text-sm">{r.reason || 'Consultation'}</p>
                  {r.note && <p className="mt-1 line-clamp-2 break-words text-sm text-muted-foreground">{r.note}</p>}
                  <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span>{formatDateTime(r.date)}</span>
                    <span className="rounded-full border px-2 py-0.5 font-semibold">{r.signed ? 'Signed' : 'Draft'}</span>
                    {r.addenda > 0 && <span>{r.addenda} correction{r.addenda === 1 ? '' : 's'} added</span>}
                  </p>
                </div>
                <Button asChild size="sm" variant="outline" className="min-h-[44px]">
                  <Link href={`/doctor/patients/${r.patientId}`}>Open chart</Link>
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
