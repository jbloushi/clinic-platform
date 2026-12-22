import { clinicTodayKey, dayKeyToDate, formatInClinic } from '@/lib/clinic-time';
import Link from 'next/link';
import { Card, CardContent } from '@/components/ui/card';
import { PageHeader } from '@/components/domain/page-header';
import { StatusBadge } from '@/components/domain/status-badge';
import { EmptyState, ErrorState } from '@/components/domain/states';
import { getDataProvider } from '@/lib/data';
import { requireStaff } from '@/lib/auth/guards';
import { formatTime } from '@/lib/utils';
import type { Appointment, Practitioner } from '@/lib/data/types';
import { ClinicCancelButton } from '@/components/domain/clinic-cancel-button';
import { prisma } from '@/lib/db';

export const dynamic = 'force-dynamic';

export default async function DoctorSchedulePage({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const staff = await requireStaff(['doctor', 'admin']);
  const { date } = await searchParams;
  const day = date ?? clinicTodayKey();

  const dp = getDataProvider();
  let practitioner: Practitioner | null = null;
  let appointments: Appointment[] = [];
  let error: string | null = null;

  try {
    if (staff.practitionerId) {
      practitioner = await dp.getPractitionerById(staff.practitionerId);
    } else {
      // Fallback: pick the first active practitioner so the demo has something to display.
      const list = await dp.getPractitioners({ activeOnly: true });
      practitioner = list[0] ?? null;
    }
    if (practitioner) {
      appointments = await dp.getAppointments({ practitionerId: practitioner.id, from: day, to: day });
      appointments.sort((a, b) => a.start.localeCompare(b.start));
    }
  } catch (e: any) {
    error = e?.message ?? 'Failed to load schedule';
  }

  // Visits booked online can be cancelled by the clinic ("Can't make it"); walk-ins have no booking to cancel.
  const holds = appointments.length
    ? await prisma.bookingHold.findMany({ where: { appointmentId: { in: appointments.map((a) => a.id) }, status: 'confirmed' }, select: { id: true, appointmentId: true } })
    : [];
  const holdByAppointment = new Map(holds.map((h) => [h.appointmentId as string, h.id]));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Today's schedule"
        description={practitioner ? `${practitioner.title} ${practitioner.firstName} ${practitioner.lastName} · ${formatInClinic(dayKeyToDate(day), { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}` : formatInClinic(dayKeyToDate(day), { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}
      />

      {error ? (
        <Card>
          <CardContent className="p-0">
            <ErrorState description={error} />
          </CardContent>
        </Card>
      ) : !practitioner ? (
        <Card>
          <CardContent className="p-0">
            <EmptyState title="No provider linked to this account" description="Ask admin to link your account to your specialist profile." />
          </CardContent>
        </Card>
      ) : appointments.length === 0 ? (
        <Card>
          <CardContent className="p-0">
            <EmptyState title="No appointments today" description="Enjoy the calm." />
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2">
          {appointments.map((a) => (
            <div key={a.id} className="space-y-1">
            <Link
              href={`/doctor/consult/${a.id}?patient=${encodeURIComponent(a.patientId)}`}
              className="block"
            >
              <Card className="transition-colors hover:border-primary/40 hover:bg-primary/5">
                <CardContent className="flex flex-wrap items-center gap-x-4 gap-y-2 py-4">
                  <div className="w-20 text-sm">
                    <div className="font-semibold">{formatTime(a.start)}</div>
                    <div className="text-xs text-muted-foreground">→ {formatTime(a.end)}</div>
                  </div>
                  <div className="min-w-[10rem] flex-1">
                    <div className="break-words font-medium">{a.patientName ?? `Patient ${a.patientId}`}</div>
                    <div className="break-words text-sm text-muted-foreground">{a.reason ?? 'Consultation'}</div>
                  </div>
                  <StatusBadge status={a.status} />
                </CardContent>
              </Card>
            </Link>
            {holdByAppointment.get(a.id) && new Date(a.start).getTime() > Date.now() && (
              <div className="flex justify-end">
                <ClinicCancelButton bookingId={holdByAppointment.get(a.id)!} />
              </div>
            )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
