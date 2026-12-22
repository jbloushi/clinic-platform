import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/domain/states';
import { RequestActions } from '@/components/domain/request-actions';
import type { PendingRequest } from '@/lib/booking/approval';
import { formatCurrency, formatDateTime } from '@/lib/utils';
import { deadlineToShow } from '@/lib/booking/policy-rules';

/** Booking requests waiting for a yes or no, soonest deadline first. */
export function RequestList({ requests, showDoctor }: { requests: PendingRequest[]; showDoctor: boolean }) {
  if (requests.length === 0) {
    return (
      <Card>
        <EmptyState title="No requests waiting" description="When a patient asks for a service that needs approval, it appears here until someone answers." />
      </Card>
    );
  }
  const soon = Date.now() + 2 * 3_600_000;
  return (
    <ul className="space-y-3">
      {requests.map((r) => {
        const urgent = r.deadline ? r.deadline.getTime() < soon : false;
        return (
          <li key={r.id}>
            <Card className="p-4">
              <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
                <div className="min-w-[14rem] flex-1 space-y-1">
                  <p className="font-semibold">
                    {r.patientName}
                    {r.forName && <span className="ml-2 text-sm font-normal text-muted-foreground">booking for {r.forName}</span>}
                  </p>
                  <p className="text-sm">
                    {r.serviceName}
                    {showDoctor && <span className="text-muted-foreground"> with {r.doctorName}</span>}
                  </p>
                  <p className="text-sm font-medium">{formatDateTime(r.startAt.toISOString())}</p>
                  <p className="text-xs text-muted-foreground">
                    {[r.branchName, r.priceMinor > 0 ? formatCurrency(r.priceMinor) : 'No charge', r.patientMobile].filter(Boolean).join(' · ')}
                  </p>
                  {r.reason && <p className="break-words rounded-md bg-muted/40 px-2.5 py-1.5 text-sm">“{r.reason}”</p>}
                  {r.deadline && (
                    <p className={`text-xs font-semibold ${urgent ? 'text-[#8A2E24]' : 'text-muted-foreground'}`}>
                      Answer by {formatDateTime(deadlineToShow(r.deadline).toISOString())}
                      {urgent && ' — soon'}
                    </p>
                  )}
                </div>
                <div className="w-full sm:w-auto sm:min-w-[14rem]">
                  <RequestActions holdId={r.id} />
                </div>
              </div>
            </Card>
          </li>
        );
      })}
    </ul>
  );
}
