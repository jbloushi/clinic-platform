'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { civilIdErrorMessage } from '@/components/domain/civil-id-error';
import { maskCivilId, validateCivilId } from '@/lib/civil-id';
import { makeT } from '@/lib/i18n/translate';

const t = makeT('en');

/** Reception records the Civil ID from the physical card. Only the last four digits are ever shown back. */
export function CivilIdCard({ patientId, initialLast4 }: { patientId: string; initialLast4: string | null }) {
  const router = useRouter();
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(!initialLast4);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    const checked = validateCivilId(value);
    if (!checked.ok) return setError(civilIdErrorMessage(checked.problem, t));
    setBusy(true);
    try {
      const res = await fetch(`/api/patients/${patientId}/civil-id`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ civilId: value }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return setError(
          data.error === 'no_mobile'
            ? 'This patient has no mobile number on file, so the Civil ID cannot be linked yet. Add a mobile number first.'
            : data.error === 'not_configured'
              ? 'Civil ID storage is not set up (CALENDAR_TOKEN_ENCRYPTION_KEY is missing).'
              : civilIdErrorMessage(data.error ?? 'generic', t),
        );
      }
      setValue('');
      setEditing(false);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Civil ID</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {!editing && initialLast4 ? (
          <div className="flex items-center gap-4">
            <p className="font-medium tabular-nums">{maskCivilId(initialLast4)}</p>
            <Button type="button" variant="outline" size="sm" onClick={() => setEditing(true)}>
              Change
            </Button>
          </div>
        ) : (
          <form onSubmit={save} className="flex flex-wrap items-start gap-2">
            <div className="min-w-[220px] flex-1 space-y-1.5">
              <input
                inputMode="numeric"
                autoComplete="off"
                aria-label="Civil ID"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                placeholder="12 digits from the card"
                className="h-9 w-full rounded-md border bg-background px-3 text-sm tabular-nums"
              />
              {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
            </div>
            <Button type="submit" size="sm" disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button>
          </form>
        )}
        <p className="text-xs text-muted-foreground">Stored encrypted. Only the last four digits are shown.</p>
      </CardContent>
    </Card>
  );
}
