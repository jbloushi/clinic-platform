'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';

const REASONS: [string, string][] = [
  ['goodwill', 'Goodwill'],
  ['duplicate_payment', 'Paid twice'],
  ['service_not_provided', 'Service not provided'],
  ['other', 'Other'],
];

/** Refund some or all of a payment. Asks for the amount and a reason, then once more before doing it. */
export function RefundForm({ paymentId, refundableMinor, currency, decimals }: { paymentId: string; refundableMinor: number; currency: string; decimals: number }) {
  const router = useRouter();
  const factor = 10 ** decimals;
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState((refundableMinor / factor).toFixed(decimals));
  const [reason, setReason] = useState('goodwill');
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const minor = Math.round(Number(amount) * factor);
  const valid = Number.isFinite(minor) && minor > 0 && minor <= refundableMinor;

  async function refund() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/payments/${paymentId}/refund`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amountMinor: minor, reason }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { message?: string };
        setError(data.message ?? 'The refund could not be made.');
        setSure(false);
        return;
      }
      setOpen(false);
      setSure(false);
      router.refresh();
    } catch {
      setError('The refund could not be made. Check your connection.');
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <Button type="button" size="sm" variant="ghost" className="min-h-[44px]" onClick={() => setOpen(true)}>
        Refund…
      </Button>
    );
  }
  return (
    <div className="space-y-2 rounded-md border bg-muted/30 p-3 text-left">
      <div className="flex flex-wrap items-end gap-2">
        <label className="space-y-1 text-xs font-medium text-muted-foreground">
          Amount ({currency})
          <input
            className="block h-11 w-28 rounded-md border border-input bg-background px-3 text-sm tabular-nums"
            type="number"
            inputMode="decimal"
            step={1 / factor}
            min={1 / factor}
            max={refundableMinor / factor}
            value={amount}
            onChange={(e) => { setAmount(e.target.value); setSure(false); }}
          />
        </label>
        <label className="space-y-1 text-xs font-medium text-muted-foreground">
          Reason
          <select className="block h-11 rounded-md border border-input bg-background px-3 text-sm" value={reason} onChange={(e) => setReason(e.target.value)}>
            {REASONS.map(([v, l]) => (
              <option key={v} value={v}>{l}</option>
            ))}
          </select>
        </label>
      </div>
      {!valid && <p className="text-xs text-[#8A2E24]">Enter an amount up to {(refundableMinor / factor).toFixed(decimals)} {currency}.</p>}
      {error && <p role="alert" className="text-xs text-[#8A2E24]">{error}</p>}
      <div className="flex flex-wrap gap-2">
        {sure ? (
          <Button type="button" size="sm" variant="destructive" className="min-h-[44px]" disabled={busy || !valid} onClick={refund}>
            {busy ? 'Refunding…' : `Yes, refund ${(minor / factor).toFixed(decimals)} ${currency}`}
          </Button>
        ) : (
          <Button type="button" size="sm" className="min-h-[44px]" disabled={!valid} onClick={() => setSure(true)}>
            Refund…
          </Button>
        )}
        <Button type="button" size="sm" variant="ghost" className="min-h-[44px]" disabled={busy} onClick={() => { setOpen(false); setSure(false); setError(null); }}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
