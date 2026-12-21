'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useT } from '@/lib/i18n/client';

/**
 * The patient's name, with a way to correct it while it exists only on their
 * account. Once it is in their medical record the clinic changes it, so the
 * site and the record can't disagree.
 */
export function NameField({ firstName, lastName, canChange }: { firstName: string; lastName: string; canChange: boolean }) {
  const t = useT();
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [first, setFirst] = useState(firstName);
  const [last, setLast] = useState(lastName);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const shown = [firstName, lastName].filter(Boolean).join(' ');

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/account/name', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ firstName: first, lastName: last, change: true }),
      });
      if (!res.ok) return setError(t('profile.nameFailed'));
      setEditing(false);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  if (!editing) {
    return (
      <div>
        <p className="mt-0.5 flex items-center justify-between gap-3 font-medium">
          <span>{shown || '—'}</span>
          {canChange && (
            <button type="button" onClick={() => setEditing(true)} className="min-h-[44px] shrink-0 px-2 text-[13px] font-semibold text-primary hover:underline">
              {t('profile.nameChange')}
            </button>
          )}
        </p>
        {!canChange && shown && <p className="mt-1 text-[12px] leading-relaxed text-muted-foreground">{t('profile.nameLocked')}</p>}
      </div>
    );
  }

  const input = 'h-11 w-full rounded-control border bg-surface px-3 text-[14px]';
  return (
    <form onSubmit={save} className="mt-1 space-y-2.5">
      <div className="grid grid-cols-2 gap-2.5">
        <input aria-label={t('details.firstName')} required value={first} onChange={(e) => setFirst(e.target.value)} className={input} />
        <input aria-label={t('details.lastName')} required value={last} onChange={(e) => setLast(e.target.value)} className={input} />
      </div>
      {error && (
        <p role="alert" className="text-[12.5px] text-[#8A2E24]">
          {error}
        </p>
      )}
      <div className="flex gap-2.5">
        <button type="submit" disabled={busy} className="min-h-[44px] rounded-control bg-primary px-4 text-[13px] font-semibold text-primary-foreground disabled:opacity-60">
          {t('profile.nameSave')}
        </button>
        <button type="button" onClick={() => setEditing(false)} disabled={busy} className="min-h-[44px] rounded-control border px-4 text-[13px] font-semibold">
          {t('profile.nameCancel')}
        </button>
      </div>
    </form>
  );
}
