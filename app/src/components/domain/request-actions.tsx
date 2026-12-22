'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';

const REASONS: [string, string][] = [
  ['', 'No reason given'],
  ['The doctor is not available at that time', 'Doctor not available then'],
  ['This service needs a different kind of visit', 'Needs a different visit'],
  ['Fully booked', 'Fully booked'],
];

/**
 * Approve or decline one booking request. Declining asks for an optional reason and then
 * once more. If someone else answered first the server says so and the list refreshes.
 */
export function RequestActions({ holdId }: { holdId: string }) {
  const router = useRouter();
  const [declining, setDeclining] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function send(decision: 'approve' | 'decline') {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/booking-holds/${holdId}/decision`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision, note: note || undefined }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { message?: string };
        setMessage(data.message ?? 'Could not save your answer.');
      }
      router.refresh();
    } catch {
      setMessage('Could not save your answer. Check your connection.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <Button type="button" className="min-h-[44px]" disabled={busy} onClick={() => send('approve')}>
          Approve
        </Button>
        {declining ? null : (
          <Button type="button" variant="outline" className="min-h-[44px]" disabled={busy} onClick={() => setDeclining(true)}>
            Decline…
          </Button>
        )}
      </div>
      {declining && (
        <div className="space-y-2 rounded-md border bg-muted/30 p-3">
          <label className="block space-y-1 text-xs font-medium text-muted-foreground">
            Reason (not shown to the patient, kept for the record)
            <select className="block h-11 w-full rounded-md border border-input bg-background px-3 text-sm" value={note} onChange={(e) => setNote(e.target.value)}>
              {REASONS.map(([v, l]) => (
                <option key={l} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <p className="text-xs text-muted-foreground">The patient is told, nothing is charged, and they are offered other times and doctors.</p>
          <div className="flex gap-2">
            <Button type="button" variant="destructive" className="min-h-[44px]" disabled={busy} onClick={() => send('decline')}>
              {busy ? 'Declining…' : 'Yes, decline'}
            </Button>
            <Button type="button" variant="ghost" className="min-h-[44px]" disabled={busy} onClick={() => setDeclining(false)}>
              Keep
            </Button>
          </div>
        </div>
      )}
      {message && (
        <p role="alert" className="text-sm text-[#8A2E24]">
          {message}
        </p>
      )}
    </div>
  );
}
