'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';

type Preview = {
  source: { name: string; mrn: number };
  counts: Record<string, number>;
};

const ERRORS: Record<string, string> = {
  not_found: 'No patient has that record number.',
  same_patient: 'That is this same patient.',
  already_merged: 'One of these records has already been merged.',
  both_have_online_accounts: 'Both patients have their own online account, so they cannot be merged automatically.',
};

/** Admin: fold a duplicate patient record into this one. Shows what moves before anything changes. */
export function MergeCard({ patientId, mrn }: { patientId: string; mrn: string | undefined }) {
  const router = useRouter();
  const [sourceMrn, setSourceMrn] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  async function call(confirm: boolean) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/patients/${patientId}/merge`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sourceMrn, confirm }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setPreview(null);
        return setError(ERRORS[data.error] ?? 'Could not merge.');
      }
      if (confirm) {
        setDone(true);
        setPreview(null);
        router.refresh();
      } else {
        setPreview(data);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Merge a duplicate</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p className="text-muted-foreground">
          Moves another record&apos;s appointments, visits, history and documents into this one (MRN {mrn ?? '—'}). The
          duplicate is hidden afterwards but kept for the audit trail.
        </p>
        {done ? (
          <p className="font-medium text-emerald-700">Merged. The duplicate has been folded into this record.</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <input
                inputMode="numeric"
                value={sourceMrn}
                onChange={(e) => {
                  setSourceMrn(e.target.value);
                  setPreview(null);
                }}
                placeholder="Duplicate's MRN"
                aria-label="Duplicate record's MRN"
                className="h-9 w-44 rounded-md border bg-background px-3 tabular-nums"
              />
              <Button type="button" variant="outline" size="sm" disabled={busy || !sourceMrn} onClick={() => call(false)}>
                Preview
              </Button>
            </div>
            {preview && (
              <div className="space-y-2 rounded-md border bg-muted/40 p-3">
                <p>
                  Merge <strong>{preview.source.name}</strong> (MRN {preview.source.mrn}) into this record? This will move{' '}
                  {Object.entries(preview.counts)
                    .filter(([, n]) => n > 0)
                    .map(([k, n]) => `${n} ${k}`)
                    .join(', ') || 'nothing but the name'}
                  .
                </p>
                <Button type="button" size="sm" disabled={busy} onClick={() => call(true)}>
                  Confirm merge
                </Button>
              </div>
            )}
            {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
          </>
        )}
      </CardContent>
    </Card>
  );
}
