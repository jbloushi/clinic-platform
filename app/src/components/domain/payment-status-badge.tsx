import { CheckCircle2, Clock, RotateCcw, XCircle } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

const TREATMENTS: Record<string, { label: string; badge: string; icon: LucideIcon }> = {
  succeeded: { label: 'Paid', badge: 'bg-tint-teal text-primary border-tint-teal-border', icon: CheckCircle2 },
  pending: { label: 'Awaiting payment', badge: 'bg-tint-gold text-accent-foreground border-tint-gold-border', icon: Clock },
  refunded: { label: 'Refunded', badge: 'bg-muted text-muted-foreground border-tint-neutral-border', icon: RotateCcw },
  failed: { label: 'Failed', badge: 'bg-[#F7E5E3] text-[#8A2E24] border-[#EBCFCB]', icon: XCircle },
};

/** A payment's state in plain words, with an icon so it never depends on colour alone. A failed payment stands out in red. */
export function PaymentStatusBadge({ status }: { status: string }) {
  const t = TREATMENTS[status] ?? { label: status.replace(/_/g, ' '), badge: 'bg-muted text-muted-foreground border-tint-neutral-border', icon: Clock };
  const Icon = t.icon;
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold', t.badge)}>
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
      {t.label}
    </span>
  );
}
