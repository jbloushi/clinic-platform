import Link from 'next/link';
import { ShieldAlert } from 'lucide-react';

/** Shown instead of a chart the signed-in staff member has no care relationship with. */
export function ChartDenied({ backHref = '/doctor/schedule' }: { backHref?: string }) {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-3 px-6 py-20 text-center">
      <ShieldAlert className="h-9 w-9 text-muted-foreground" aria-hidden />
      <h1 className="font-editorial text-xl font-semibold">You can&apos;t open this chart</h1>
      <p className="text-sm text-muted-foreground">
        Charts are available to the doctor treating the patient. If you need access, ask an administrator. This attempt
        has been recorded.
      </p>
      <Link href={backHref} className="inline-flex min-h-[44px] items-center text-sm font-semibold text-primary hover:underline">
        Back to schedule
      </Link>
    </div>
  );
}
