import Link from 'next/link';
import { getT } from '@/lib/i18n/server';
import type { BranchContact } from '@/lib/booking/change-options';

/** Shown in place of a time picker when the policy no longer allows moving the visit. */
export async function ChangeClosed({ reason, contact }: { reason: string; contact: BranchContact }) {
  const { t } = await getT();
  return (
    <div className="rounded-card border border-tint-gold-border bg-tint-gold p-5 text-[13.5px] leading-relaxed text-foreground">
      <p>{reason}</p>
      <div className="mt-2 flex flex-wrap gap-x-5">
        <Link href={contact.href} className="inline-flex min-h-[44px] items-center font-semibold text-primary hover:underline">
          {contact.label}
        </Link>
        <Link href="/account/appointments" className="inline-flex min-h-[44px] items-center font-semibold text-primary hover:underline">
          {t('resched.back')}
        </Link>
      </div>
    </div>
  );
}
