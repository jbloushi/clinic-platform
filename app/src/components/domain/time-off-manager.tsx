'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';

type Entry = { id: string; startDate: string; endDate: string; reason: string | null };
type Affected = { id: string; start: string; patientName: string; status: string };

const input = 'h-11 w-full rounded-md border border-input bg-background px-3 text-sm';
const fmt = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/**
 * Days a doctor is away. Slots inside them stop being offered straight away; visits
 * already booked are not cancelled, they are listed here so someone can move them.
 */
export function TimeOffManager({ specialistId, initial, today }: { specialistId: string; initial: Entry[]; today: string }) {
  const router = useRouter();
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(today);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [affected, setAffected] = useState<Affected[] | null>(null);
  const [busy, setBusy] = useState(false);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setAffected(null);
    try {
      const res = await fetch(`/api/providers/${specialistId}/time-off`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ startDate, endDate, reason: reason || undefined }),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string; affected?: Affected[] };
      if (!res.ok) return setError(data.message ?? 'Could not save. Check the dates.');
      setAffected(data.affected ?? []);
      setReason('');
      router.refresh();
    } catch {
      setError('Could not save. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    setBusy(true);
    await fetch(`/api/providers/${specialistId}/time-off?timeOffId=${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => null);
    setBusy(false);
    setAffected(null);
    router.refresh();
  }

  return (
    <div className="space-y-5">
      <form onSubmit={add} className="grid gap-3 sm:grid-cols-4 sm:items-end">
        <label className="space-y-1 text-xs font-medium text-muted-foreground">
          First day away
          <input className={input} type="date" min={today} value={startDate} onChange={(e) => { setStartDate(e.target.value); if (e.target.value > endDate) setEndDate(e.target.value); }} required />
        </label>
        <label className="space-y-1 text-xs font-medium text-muted-foreground">
          Last day away
          <input className={input} type="date" min={startDate} value={endDate} onChange={(e) => setEndDate(e.target.value)} required />
        </label>
        <label className="space-y-1 text-xs font-medium text-muted-foreground">
          Reason (optional)
          <input className={input} type="text" maxLength={200} placeholder="e.g. Annual leave" value={reason} onChange={(e) => setReason(e.target.value)} />
        </label>
        <Button type="submit" className="min-h-[44px]" disabled={busy}>
          {busy ? 'Saving…' : 'Add time off'}
        </Button>
      </form>

      {error && (
        <p role="alert" className="text-sm text-[#8A2E24]">
          {error}
        </p>
      )}

      {affected && (
        <div role="status" className={`rounded-md border px-3 py-2.5 text-sm ${affected.length ? 'border-tint-gold-border bg-tint-gold text-accent-foreground' : 'border-tint-teal-border bg-tint-teal text-primary'}`}>
          {affected.length === 0 ? (
            <p>Saved. No visits are booked in those days, and no new ones will be offered.</p>
          ) : (
            <>
              <p className="font-semibold">
                Saved. {affected.length} booked visit{affected.length === 1 ? '' : 's'} fall in these days and still need to be moved or cancelled:
              </p>
              <ul className="mt-1.5 list-disc space-y-0.5 pl-5">
                {affected.map((a) => (
                  <li key={a.id}>
                    {a.patientName} — {new Date(a.start).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kuwait' })}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}

      {initial.length === 0 ? (
        <p className="text-sm text-muted-foreground">No time off scheduled.</p>
      ) : (
        <ul className="divide-y rounded-md border">
          {initial.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
              <span>
                <span className="font-medium">{t.startDate === t.endDate ? fmt(t.startDate) : `${fmt(t.startDate)} to ${fmt(t.endDate)}`}</span>
                {t.reason && <span className="ml-2 text-muted-foreground">— {t.reason}</span>}
              </span>
              <Button type="button" size="sm" variant="ghost" className="min-h-[44px]" disabled={busy} onClick={() => remove(t.id)}>
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
