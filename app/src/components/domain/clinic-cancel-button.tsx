'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';

/** "Can't make it": the clinic cancels a confirmed visit. Always refunds in full and sends the patient other times. */
export function ClinicCancelButton({ bookingId, label = "Can't make it" }: { bookingId: string; label?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function cancel() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/bookings/${bookingId}/clinic-cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: reason || undefined }),
      });
      if (!res.ok) {
        setError('Could not cancel this visit. It may already have changed.');
        return;
      }
      setOpen(false);
      router.refresh();
    } catch {
      setError('Could not cancel this visit. Check your connection.');
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <Button type="button" size="sm" variant="ghost" className="min-h-[44px]" onClick={() => setOpen(true)}>
        {label}
      </Button>
    );
  }
  return (
    <div className="space-y-2 rounded-md border bg-muted/30 p-3 text-left">
      <p className="text-sm font-medium">Cancel this visit?</p>
      <p className="text-xs text-muted-foreground">The patient is refunded in full whatever the usual cut-off, told, and sent other times and doctors to choose from.</p>
      <input
        className="block h-11 w-full rounded-md border border-input bg-background px-3 text-sm"
        placeholder="Reason, for the record (optional)"
        maxLength={300}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        aria-label="Reason for cancelling"
      />
      {error && (
        <p role="alert" className="text-xs text-[#8A2E24]">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="button" size="sm" variant="destructive" className="min-h-[44px]" disabled={busy} onClick={cancel}>
          {busy ? 'Cancelling…' : 'Yes, cancel the visit'}
        </Button>
        <Button type="button" size="sm" variant="ghost" className="min-h-[44px]" disabled={busy} onClick={() => setOpen(false)}>
          Keep it
        </Button>
      </div>
    </div>
  );
}
