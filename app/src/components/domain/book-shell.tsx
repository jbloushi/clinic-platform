import { PatientShell } from './patient-shell';
import { BookProgress } from './book-progress';

/**
 * Chrome for the booking journey — the entry choices, the service/slot pickers,
 * and the details form.
 *
 * Booking is one funnel, so it reads as a single screen changing rather than
 * three different pages: the same back affordance in the same place, the same
 * measure, the same header. This is now `PatientShell`'s focused variant, which
 * also keeps the patient's bottom navigation present throughout — the funnel
 * used to render no navigation at all.
 */
export function BookShell({
  backHref,
  backLabel,
  title,
  description,
  embedded,
  step,
  children,
}: {
  /** Inside the account layout, which already provides the page chrome. */
  embedded?: boolean;
  /** Which stage of the booking this screen is: 1 choose, 2 your details, 3 review and pay. */
  step?: 1 | 2 | 3;
  backHref: string;
  backLabel?: string;
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <PatientShell
      variant="focused"
      embedded={embedded}
      backHref={backHref}
      backLabel={backLabel}
      title={title}
      description={description}
    >
      {step && <BookProgress step={step} />}
      {children}
    </PatientShell>
  );
}
