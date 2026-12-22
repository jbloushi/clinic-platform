'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Send } from 'lucide-react';
import { useT } from '@/lib/i18n/client';

/** The last step for a service that needs approval: send the request. Nothing is paid here. */
export function ApprovalRequest({ holdId }: { holdId: string }) {
  const t = useT();
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/booking-holds/${holdId}/request-approval`, { method: 'POST' });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error === 'too_soon' ? t('approval.tooSoon') : data.error === 'expired' ? t('review.holdExpired') : t('approval.failed'));
        return;
      }
      router.push(`/book/requested?id=${holdId}`);
      router.refresh();
    } catch {
      setError(t('approval.failed'));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex flex-1 flex-col">
      <h2 className="mb-2.5 text-[12px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">{t('approval.title')}</h2>
      <p className="rounded-control border bg-surface p-3.5 text-[13px] leading-relaxed">{t('approval.intro')}</p>
      <p className="mt-3 flex gap-2 rounded-control bg-muted p-3 text-[11.5px] leading-relaxed text-muted-foreground">
        <Send className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
        {t('approval.noCharge')}
      </p>
      {error && (
        <p role="alert" className="mt-4 rounded-control border border-[#EBCFCB] bg-[#F7E5E3] px-3 py-2.5 text-[12.5px] text-[#8A2E24]">
          {error}
        </p>
      )}
      <div className="sticky-action-bar -mx-5 mt-6 flex gap-2.5 px-5 pt-3.5 md:-mx-8 md:px-8">
        <button
          type="button"
          onClick={send}
          disabled={loading}
          className="press-scale flex min-h-[48px] flex-1 items-center justify-center rounded-[13px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground disabled:opacity-60"
        >
          {loading ? t('approval.sending') : t('approval.send')}
        </button>
      </div>
    </div>
  );
}
