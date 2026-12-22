import { PageHeader } from '@/components/domain/page-header';
import { RequestList } from '@/components/domain/request-list';
import { requireStaff } from '@/lib/auth/guards';
import { listPendingRequests } from '@/lib/booking/approval';

export const dynamic = 'force-dynamic';

/** Every booking request waiting for an answer. Reception and admins can answer any of them; a doctor can answer their own too. */
export default async function RequestsPage() {
  await requireStaff(['reception', 'admin']);
  const requests = await listPendingRequests();
  return (
    <div className="space-y-6">
      <PageHeader
        title="Booking requests"
        description={
          requests.length
            ? `${requests.length} waiting for an answer. Whoever answers first decides; the other sees it already handled.`
            : 'Requests for services that need approval, waiting for a yes or no.'
        }
      />
      <RequestList requests={requests} showDoctor />
    </div>
  );
}
