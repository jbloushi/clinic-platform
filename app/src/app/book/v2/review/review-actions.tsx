'use client';

import { useLocale, useT } from '@/lib/i18n/client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Banknote, Check, CreditCard, Lock } from 'lucide-react';
import { cn, formatPrice } from '@/lib/utils';

type PaymentMethod = 'card' | 'cash';

export function ReviewActions({
  holdId,
  feeMinor,
  retry,
  allowPayLater,
  policyLines,
  commitWarnings,
}: {
  holdId: string;
  feeMinor: number;
  /** A previous finalization attempt failed after payment — retrying must not charge again. */
  retry: boolean;
  /** Booking policy: pay at the clinic is offered (or payment isn't required at all). */
  allowPayLater: boolean;
  /** Patient-facing booking policy summary. */
  policyLines: string[];
  /** Set when the visit is already too close to change or cancel online. */
  commitWarnings: string[];
}) {
  const t = useT();
  const locale = useLocale();
  const router = useRouter();
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('card');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function pay() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/booking-holds/${holdId}/finalize`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paymentMethod }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(
          data.error === 'hold_expired'
            ? t('review.holdExpired')
            : data.error === 'pay_at_clinic_not_allowed'
              ? t('review.mustPayOnline')
              : data.error === 'finalization_failed'
                ? t('review.finalizationFailed')
                : t('review.failed'),
        );
        return;
      }
      if (data.redirectUrl) {
        // Online payment: hand over to the (simulated) KNET checkout.
        window.location.href = data.redirectUrl;
        return;
      }
      router.push(`/book/confirmed?id=${holdId}`);
      router.refresh();
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex flex-1 flex-col">
      {retry && (
        <p className="mb-4 rounded-control border border-tint-gold-border bg-tint-gold p-3.5 text-[12.5px] leading-relaxed text-accent-foreground">
          {t('review.retryNote')}
        </p>
      )}

      <h2 className="mb-2.5 text-[12px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">{t('review.payWith')}</h2>
      <div className="space-y-2.5" role="radiogroup" aria-label={t('review.method')}>
        <PaymentOption
          selected={paymentMethod === 'card'}
          onSelect={() => setPaymentMethod('card')}
          icon={<CreditCard className="h-[18px] w-[18px]" aria-hidden />}
          label={t('review.card')}
          hint={t('review.cardHint')}
        />
        {allowPayLater && (
          <PaymentOption
            selected={paymentMethod === 'cash'}
            onSelect={() => setPaymentMethod('cash')}
            icon={<Banknote className="h-[18px] w-[18px]" aria-hidden />}
            label={t('review.cash')}
            hint={t('review.cashHint', { amount: formatPrice(feeMinor, 'KWD', locale) })}
          />
        )}
      </div>

      {commitWarnings.length > 0 && (
        <div role="note" className="mt-4 space-y-1 rounded-control border border-tint-gold-border bg-tint-gold p-3.5 text-[13px] font-medium leading-relaxed text-foreground">
          {commitWarnings.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      )}

      {policyLines.length > 0 && (
        <div className="mt-4 rounded-control border bg-surface p-3.5">
          <h3 className="mb-1.5 text-[12px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">{t('review.policy')}</h3>
          <ul className="list-disc space-y-1 ps-4 text-[12.5px] leading-relaxed text-muted-foreground">
            {policyLines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      )}

      <p className="mt-4 flex gap-2 rounded-control bg-muted p-3 text-[11.5px] leading-relaxed text-muted-foreground">
        <Lock className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
        {paymentMethod === 'card'
          ? t('review.noteCard')
          : t('review.noteCash')}
      </p>

      {error && (
        <p role="alert" className="mt-4 rounded-control border border-[#EBCFCB] bg-[#F7E5E3] px-3 py-2.5 text-[12.5px] text-[#8A2E24]">
          {error}
        </p>
      )}

      <div className="sticky-action-bar -mx-5 mt-6 flex gap-2.5 px-5 pt-3.5 md:-mx-8 md:px-8">
        <button
          type="button"
          onClick={pay}
          disabled={loading}
          className="press-scale flex min-h-[48px] flex-1 items-center justify-center rounded-[13px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
        >
          {loading
            ? t('review.confirming')
            : paymentMethod === 'card'
              ? t('review.pay', { amount: formatPrice(feeMinor, 'KWD', locale) })
              : t('review.reserve')}
        </button>
      </div>
    </div>
  );
}

function PaymentOption({
  selected,
  onSelect,
  icon,
  label,
  hint,
}: {
  selected: boolean;
  onSelect: () => void;
  icon: React.ReactNode;
  label: string;
  hint: string;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={cn(
        'press-scale flex w-full items-center gap-3 rounded-[13px] border bg-surface p-3.5 text-start',
        selected ? 'border-[1.5px] border-primary' : 'hover:bg-muted',
      )}
    >
      <span
        className={cn(
          'flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-md',
          selected ? 'bg-tint-teal text-primary' : 'bg-muted text-muted-foreground',
        )}
      >
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[14px] font-semibold">{label}</span>
        <span className="block text-[11.5px] text-muted-foreground">{hint}</span>
      </span>
      {selected && (
        <span aria-hidden className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
          <Check className="h-3 w-3" />
        </span>
      )}
    </button>
  );
}
