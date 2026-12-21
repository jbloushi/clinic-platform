'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';

type Kind = 'allergy' | 'problem' | 'medication' | 'vitals';
type Field = { name: string; label: string; type?: 'text' | 'date' | 'number'; step?: string; options?: string[]; required?: boolean; placeholder?: string };

const FORMS: Record<Kind, { open: string; title: string; fields: Field[] }> = {
  allergy: {
    open: 'Add allergy',
    title: 'New allergy',
    fields: [
      { name: 'substance', label: 'Allergic to', required: true, placeholder: 'e.g. Penicillin' },
      { name: 'reaction', label: 'Reaction', placeholder: 'e.g. Rash' },
      { name: 'severity', label: 'Severity', options: ['', 'mild', 'moderate', 'severe'] },
    ],
  },
  problem: {
    open: 'Add problem',
    title: 'New problem or diagnosis',
    fields: [
      { name: 'label', label: 'Problem', required: true, placeholder: 'e.g. Type 2 diabetes' },
      { name: 'code', label: 'Code (optional)', placeholder: 'e.g. E11' },
      { name: 'onsetDate', label: 'Since', type: 'date' },
    ],
  },
  medication: {
    open: 'Add medication',
    title: 'New medication',
    fields: [
      { name: 'name', label: 'Medication', required: true, placeholder: 'e.g. Metformin 500 mg' },
      { name: 'dosage', label: 'Directions', placeholder: 'e.g. twice daily with meals' },
      { name: 'startDate', label: 'Started', type: 'date' },
    ],
  },
  vitals: {
    open: 'Record vitals',
    title: 'New measurements',
    fields: [
      { name: 'systolic', label: 'BP upper', type: 'number', placeholder: '120' },
      { name: 'diastolic', label: 'BP lower', type: 'number', placeholder: '80' },
      { name: 'pulse', label: 'Pulse (bpm)', type: 'number' },
      { name: 'temperatureC', label: 'Temp (°C)', type: 'number', step: '0.1' },
      { name: 'weightKg', label: 'Weight (kg)', type: 'number', step: '0.1' },
      { name: 'heightCm', label: 'Height (cm)', type: 'number', step: '0.1' },
    ],
  },
};

const input = 'h-11 w-full rounded-md border border-input bg-background px-3 text-sm';

/** A small "add" form for one kind of chart entry. */
export function ChartAddForm({ patientId, kind }: { patientId: string; kind: Kind }) {
  const router = useRouter();
  const spec = FORMS[kind];
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const body: Record<string, unknown> = { kind };
    for (const f of spec.fields) {
      const v = (values[f.name] ?? '').trim();
      if (v === '') continue;
      body[f.name] = f.type === 'number' ? Number(v) : v;
    }
    try {
      const res = await fetch(`/api/patients/${patientId}/chart`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { message?: string };
        setError(data.message ?? 'Could not save. Check the entry and try again.');
        return;
      }
      setValues({});
      setOpen(false);
      router.refresh();
    } catch {
      setError('Could not save. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <Button type="button" size="sm" variant="outline" className="min-h-[44px]" onClick={() => setOpen(true)}>
        {spec.open}
      </Button>
    );
  }

  return (
    <form onSubmit={submit} className="mt-3 space-y-3 rounded-md border bg-muted/30 p-3">
      <p className="text-sm font-semibold">{spec.title}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {spec.fields.map((f) => (
          <label key={f.name} className="space-y-1 text-xs font-medium text-muted-foreground">
            {f.label}
            {f.options ? (
              <select className={input} value={values[f.name] ?? ''} onChange={(e) => setValues({ ...values, [f.name]: e.target.value })}>
                {f.options.map((o) => (
                  <option key={o} value={o}>
                    {o === '' ? 'Not stated' : o[0].toUpperCase() + o.slice(1)}
                  </option>
                ))}
              </select>
            ) : (
              <input
                className={input}
                type={f.type ?? 'text'}
                step={f.step}
                inputMode={f.type === 'number' ? 'decimal' : undefined}
                required={f.required}
                placeholder={f.placeholder}
                value={values[f.name] ?? ''}
                onChange={(e) => setValues({ ...values, [f.name]: e.target.value })}
              />
            )}
          </label>
        ))}
      </div>
      {error && (
        <p role="alert" className="text-sm text-[#8A2E24]">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" size="sm" className="min-h-[44px]" disabled={busy}>
          {busy ? 'Saving…' : 'Save'}
        </Button>
        <Button type="button" size="sm" variant="ghost" className="min-h-[44px]" disabled={busy} onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** "No known allergies" has to be a clinician's statement, not an empty list. */
export function ConfirmNoAllergies({ patientId }: { patientId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function confirm() {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/patients/${patientId}/chart`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'confirm_no_allergies' }),
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) return setError('Could not save. Try again.');
    router.refresh();
  }
  return (
    <span className="inline-flex flex-col gap-1">
      <Button type="button" size="sm" variant="outline" className="min-h-[44px]" disabled={busy} onClick={confirm}>
        Confirm no known allergies
      </Button>
      {error && <span className="text-xs text-[#8A2E24]">{error}</span>}
    </span>
  );
}

type Action = 'remove' | 'resolve' | 'reactivate' | 'stop';
const LABEL: Record<Action, string> = { remove: 'Remove (entered in error)', resolve: 'Mark resolved', reactivate: 'Reactivate', stop: 'Stop' };

/** Row buttons: resolve, stop, reactivate or remove an entry. Removal asks first. */
export function ChartItemActions({ patientId, kind, itemId, actions }: { patientId: string; kind: 'allergy' | 'problem' | 'medication'; itemId: string; actions: Action[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(action: Action) {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/patients/${patientId}/chart`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind, itemId, action }),
    }).catch(() => null);
    setBusy(false);
    setAsking(false);
    if (!res?.ok) return setError('Could not save.');
    router.refresh();
  }

  return (
    <span className="flex flex-wrap items-center justify-end gap-1">
      {actions.map((a) =>
        a === 'remove' && asking ? (
          <span key={a} className="flex items-center gap-1">
            <Button type="button" size="sm" variant="destructive" className="min-h-[44px]" disabled={busy} onClick={() => run('remove')}>
              Yes, remove
            </Button>
            <Button type="button" size="sm" variant="ghost" className="min-h-[44px]" onClick={() => setAsking(false)}>
              Keep
            </Button>
          </span>
        ) : (
          <Button key={a} type="button" size="sm" variant="ghost" className="min-h-[44px]" disabled={busy} onClick={() => (a === 'remove' ? setAsking(true) : run(a))}>
            {LABEL[a]}
          </Button>
        ),
      )}
      {error && <span className="text-xs text-[#8A2E24]">{error}</span>}
    </span>
  );
}
