'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';

type Details = {
  firstName: string;
  lastName: string;
  mobile: string;
  email: string;
  dateOfBirth: string;
  sex: string;
  address: string;
  nationality: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
  insuranceNote: string;
};

const input = 'h-11 w-full rounded-md border border-input bg-background px-3 text-sm';

/** Correct a patient's details after registration, including emergency contact and insurance. */
export function EditDetailsCard({ patientId, initial }: { patientId: string; initial: Details }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [v, setV] = useState<Details>(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof Details) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setV({ ...v, [k]: e.target.value });

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/patients/${patientId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(v),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { message?: string };
        setError(data.message ?? 'Could not save. Check the details and try again.');
        return;
      }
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
      <Button type="button" variant="outline" className="min-h-[44px]" onClick={() => setOpen(true)}>
        Edit details
      </Button>
    );
  }

  const field = (k: keyof Details, label: string, type = 'text') => (
    <label className="space-y-1 text-xs font-medium text-muted-foreground">
      {label}
      <input className={input} type={type} value={v[k]} onChange={set(k)} required={k === 'firstName' || k === 'lastName'} />
    </label>
  );

  return (
    <form onSubmit={save} className="space-y-4 rounded-md border bg-muted/30 p-4">
      <div className="grid gap-3 sm:grid-cols-2">
        {field('firstName', 'First name')}
        {field('lastName', 'Last name')}
        {field('mobile', 'Mobile')}
        {field('email', 'Email', 'email')}
        {field('dateOfBirth', 'Date of birth', 'date')}
        <label className="space-y-1 text-xs font-medium text-muted-foreground">
          Sex
          <select className={input} value={v.sex} onChange={set('sex')}>
            <option value="unknown">Not stated</option>
            <option value="female">Female</option>
            <option value="male">Male</option>
            <option value="other">Other</option>
          </select>
        </label>
        {field('nationality', 'Nationality')}
        {field('address', 'Address')}
        {field('emergencyContactName', 'Emergency contact name')}
        {field('emergencyContactPhone', 'Emergency contact phone')}
        <div className="sm:col-span-2">{field('insuranceNote', 'Insurance (insurer and policy number)')}</div>
      </div>
      {error && (
        <p role="alert" className="text-sm text-[#8A2E24]">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" className="min-h-[44px]" disabled={busy}>
          {busy ? 'Saving…' : 'Save details'}
        </Button>
        <Button type="button" variant="ghost" className="min-h-[44px]" disabled={busy} onClick={() => { setV(initial); setOpen(false); }}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
