import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/domain/states';
import { PageHeader } from '@/components/domain/page-header';
import { RequestList } from '@/components/domain/request-list';
import { requireStaff } from '@/lib/auth/guards';
import { listPendingRequests } from '@/lib/booking/approval';

export const dynamic = 'force-dynamic';

/** Requests for this doctor's own appointments, waiting for their answer (reception can also answer them). */
export default async function DoctorRequestsPage() {
  const staff = await requireStaff(['doctor']);
  if (!staff.practitionerId) {
    return (
      <div className="space-y-6">
        <PageHeader title="Booking requests" description="Requests waiting for your answer." />
        <Card><EmptyState title="No provider linked to this account" description="Ask an admin to link your account to your specialist profile." /></Card>
      </div>
    );
  }
  const requests = await listPendingRequests({ practitionerId: staff.practitionerId });
  return (
    <div className="space-y-6">
      <PageHeader
        title="Booking requests"
        description={requests.length ? `${requests.length} waiting for your answer. Reception can answer them too; the first answer counts.` : 'Requests for your appointments waiting for a yes or no.'}
      />
      <RequestList requests={requests} showDoctor={false} />
    </div>
  );
}
