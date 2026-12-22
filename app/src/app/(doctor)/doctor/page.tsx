import { CLINIC_TIME_ZONE, clinicTodayKey } from '@/lib/clinic-time';
import Link from 'next/link';
import { CalendarDays, LayoutDashboard } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/domain/page-header';
import { StatCard } from '@/components/domain/stat-card';
import { StatusBadge } from '@/components/domain/status-badge';
import { EmptyState } from '@/components/domain/states';
import { getDataProvider } from '@/lib/data';
import { requireStaff } from '@/lib/auth/guards';
import { formatTime } from '@/lib/utils';
import type { Appointment } from '@/lib/data/types';
import { RequestsBanner } from '@/components/domain/requests-banner';
import { listPendingRequests } from '@/lib/booking/approval';

export const dynamic = 'force-dynamic';

export default async function DoctorDashboardPage() {
  const staff = await requireStaff(['doctor', 'admin']);
  const today = clinicTodayKey();
  const dp = getDataProvider();

  let practitionerId = staff.practitionerId;
  if (!practitionerId) {
    const list = await dp.getPractitioners({ activeOnly: true }).catch(() => []);
    practitionerId = list[0]?.id;
  }
  let appointments: Appointment[] = [];
  if (practitionerId) {
    appointments = await dp.getAppointments({ practitionerId, from: today, to: today }).catch(() => []);
    appointments.sort((a, b) => a.start.localeCompare(b.start));
  }
  const next = appointments.find((a) => new Date(a.start).getTime() > Date.now());

  const done = appointments.filter((a) => a.status === 'completed').length;
  const waiting = practitionerId && staff.practitionerId ? (await listPendingRequests({ practitionerId })).length : 0;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Overview"
        icon={<LayoutDashboard className="h-5 w-5" />}
        title={`Good day, Dr. ${staff.firstName}`}
        description={new Date().toLocaleDateString('en-US', { timeZone: CLINIC_TIME_ZONE, weekday: 'long', month: 'long', day: 'numeric' })}
      />

      <RequestsBanner count={waiting} href="/doctor/requests" />

      <div className="grid gap-4 sm:grid-cols-2">
        <StatCard
          icon={<CalendarDays className="h-4 w-4" />}
          label="Appointments today"
          value={String(appointments.length)}
          helper={done > 0 ? `${done} completed` : undefined}
        />
        <Card>
          <CardHeader className="py-4"><CardTitle className="text-sm text-muted-foreground">Next patient</CardTitle></CardHeader>
          <CardContent>
            {next ? (
              <div className="flex items-center gap-3">
                <div>
                  <p className="text-sm font-semibold">{next.patientName ?? next.patientId}</p>
                  <p className="text-xs text-muted-foreground">at {formatTime(next.start)} · {next.reason ?? 'Consultation'}</p>
                </div>
                <StatusBadge status={next.status} />
                <Button asChild size="sm" className="ml-auto min-h-[44px]">
                  <Link href={`/doctor/consult/${next.id}?patient=${encodeURIComponent(next.patientId)}`}>Open consult</Link>
                </Button>
              </div>
            ) : (
              <EmptyState title="No more patients today" />
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader><CardTitle className="text-base">Today&apos;s schedule</CardTitle></CardHeader>
        <CardContent className="p-0">
          {appointments.length === 0 ? (
            <EmptyState title="Nothing on the calendar today" />
          ) : (
            <ul className="divide-y">
              {appointments.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 p-4">
                  <div className="w-16 text-sm font-medium">{formatTime(a.start)}</div>
                  {/* On a phone the status and Open wrap under the name instead of squeezing it to "Patie…". */}
                  <div className="min-w-[10rem] flex-1">
                    <p className="break-words font-medium">{a.patientName ?? a.patientId}</p>
                    <p className="break-words text-sm text-muted-foreground">{a.reason ?? 'Consultation'}</p>
                  </div>
                  <StatusBadge status={a.status} />
                  <Button asChild size="sm" variant="ghost" className="min-h-[44px] min-w-[44px]">
                    <Link href={`/doctor/consult/${a.id}?patient=${encodeURIComponent(a.patientId)}`}>Open</Link>
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
