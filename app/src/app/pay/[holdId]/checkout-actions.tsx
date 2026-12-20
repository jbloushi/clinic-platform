'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

const T = {
  en: { pay: 'Simulate successful payment', fail: 'Simulate failed payment', failed: 'The simulated payment failed. You can try again before the deadline.', error: 'Something went wrong. Please try again.', expired: 'This booking was released. Please book again.', working: 'Processing…' },
  ar: { pay: 'محاكاة دفع ناجح', fail: 'محاكاة دفع فاشل', failed: 'فشل الدفع التجريبي. تقدر تعيد المحاولة قبل انتهاء الوقت.', error: 'صار خطأ. حاول مرة ثانية.', expired: 'انلغى الحجز. احجز من جديد.', working: 'جاري المعالجة…' },
} as const;

/** Buttons of the simulated KNET checkout — a tester picks the outcome. */
export function CheckoutActions({ holdId, lang }: { holdId: string; lang: 'en' | 'ar' }) {
  const t = T[lang];
  const router = useRouter();
  const [busy, setBusy] = useState<'succeeded' | 'failed' | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function settle(outcome: 'succeeded' | 'failed') {
    setBusy(outcome);
    setMessage(null);
    try {
      const res = await fetch('/api/payments/mock/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ holdId, outcome }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.outcome === 'confirmed' && data.redirect) return router.push(data.redirect);
      if (res.ok && data.outcome === 'failed') return setMessage(t.failed);
      if (data.error === 'hold_expired' || data.error === 'hold_not_active' || data.outcome === 'refunded_late') {
        setMessage(t.expired);
        return router.refresh();
      }
      setMessage(t.error);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-2.5">
      <button
        type="button"
        onClick={() => settle('succeeded')}
        disabled={busy !== null}
        className="press-scale flex min-h-[48px] w-full items-center justify-center rounded-[13px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
      >
        {busy === 'succeeded' ? t.working : t.pay}
      </button>
      <button
        type="button"
        onClick={() => settle('failed')}
        disabled={busy !== null}
        className="press-scale flex min-h-[44px] w-full items-center justify-center rounded-[13px] border px-5 text-[14px] font-medium hover:bg-muted disabled:opacity-60"
      >
        {busy === 'failed' ? t.working : t.fail}
      </button>
      {message && (
        <p role="alert" className="rounded-control border border-[#EBCFCB] bg-[#F7E5E3] px-3 py-2.5 text-[12.5px] text-[#8A2E24]">
          {message}
        </p>
      )}
    </div>
  );
}
