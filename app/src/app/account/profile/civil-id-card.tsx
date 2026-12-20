'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { civilIdErrorMessage } from '@/components/domain/civil-id-error';
import { maskCivilId, validateCivilId } from '@/lib/civil-id';
import { useT } from '@/lib/i18n/client';

/** Add, change or remove the signed-in patient's Civil ID. */
export function CivilIdCard({ initialLast4 }: { initialLast4: string | null }) {
  const t = useT();
  const router = useRouter();
  const [last4, setLast4] = useState(initialLast4);
  const [editing, setEditing] = useState(!initialLast4);
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    const checked = validateCivilId(value);
    if (!checked.ok) return setError(civilIdErrorMessage(checked.problem, t));
    setBusy(true);
    try {
      const res = await fetch('/api/account/civil-id', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ civilId: value }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return setError(civilIdErrorMessage(data.error ?? 'generic', t));
      setLast4(data.last4);
      setValue('');
      setEditing(false);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    try {
      await fetch('/api/account/civil-id', { method: 'DELETE' });
      setLast4(null);
      setEditing(true);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t('civil.label')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {!editing && last4 ? (
          <>
            <p className="font-medium">
              {t('civil.saved')} <bdi dir="ltr" className="tabular-nums">{maskCivilId(last4)}</bdi>
            </p>
            <div className="flex gap-4 text-[13px] font-semibold">
              <button type="button" onClick={() => setEditing(true)} className="text-primary hover:underline">
                {t('civil.change')}
              </button>
              <button type="button" onClick={remove} disabled={busy} className="text-muted-foreground hover:underline disabled:opacity-60">
                {t('civil.remove')}
              </button>
            </div>
          </>
        ) : (
          <form onSubmit={save} className="space-y-2.5">
            <input
              dir="ltr"
              inputMode="numeric"
              autoComplete="off"
              aria-label={t('civil.label')}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder={t('civil.placeholder')}
              className="h-[44px] w-full rounded-control border bg-surface px-3 text-[14px] tabular-nums tracking-wide"
            />
            <p className="text-[12px] text-muted-foreground">{t('civil.hintProfile')}</p>
            {error && (
              <p role="alert" className="rounded-control border border-[#EBCFCB] bg-[#F7E5E3] px-3 py-2 text-[12.5px] text-[#8A2E24]">
                {error}
              </p>
            )}
            <button
              type="submit"
              disabled={busy}
              className="press-scale min-h-[44px] rounded-control bg-primary px-4 text-[13.5px] font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
            >
              {busy ? t('civil.saving') : t('civil.add')}
            </button>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
