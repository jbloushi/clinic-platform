import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { PageHeader } from '@/components/domain/page-header';
import { EmptyState } from '@/components/domain/states';
import { TimeOffManager } from '@/components/domain/time-off-manager';
import { requireStaff } from '@/lib/auth/guards';
import { listTimeOff } from '@/lib/data/time-off';
import { clinicTodayKey } from '@/lib/clinic-time';

export const dynamic = 'force-dynamic';

export default async function TimeOffPage() {
  const staff = await requireStaff(['doctor']);
  if (!staff.practitionerId) {
    return (
      <div className="space-y-6">
        <PageHeader title="Time off" description="Days you are away." />
        <Card><EmptyState title="No provider linked to this account" description="Ask an admin to link your account to your specialist profile." /></Card>
      </div>
    );
  }
  const today = clinicTodayKey();
  return (
    <div className="space-y-6">
      <PageHeader title="Time off" description="Days you are away. Patients can't book you on these days." />
      <Card>
        <CardHeader><CardTitle className="text-base">Plan time off</CardTitle></CardHeader>
        <CardContent>
          <TimeOffManager specialistId={staff.practitionerId} initial={await listTimeOff(staff.practitionerId, today)} today={today} />
        </CardContent>
      </Card>
    </div>
  );
}
