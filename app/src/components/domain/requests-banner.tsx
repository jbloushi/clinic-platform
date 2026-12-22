import Link from 'next/link';
import { ClipboardCheck } from 'lucide-react';

/** A line at the top of a staff page when booking requests are waiting for an answer. Nothing when there are none. */
export function RequestsBanner({ count, href }: { count: number; href: string }) {
  if (count === 0) return null;
  return (
    <Link
      href={href}
      className="flex min-h-[44px] items-center gap-2.5 rounded-md border border-tint-gold-border bg-tint-gold px-3.5 py-2.5 text-sm font-semibold text-accent-foreground hover:underline"
    >
      <ClipboardCheck className="h-4 w-4 shrink-0" aria-hidden />
      {count} booking request{count === 1 ? '' : 's'} waiting for an answer
    </Link>
  );
}
