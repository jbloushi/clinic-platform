'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ShieldCheck } from 'lucide-react';
import { civilIdErrorMessage } from '@/components/domain/civil-id-error';
import { validateCivilId } from '@/lib/civil-id';
import { useT } from '@/lib/i18n/client';
import { Field, SubmitButton, ErrorMessage } from './details-form';

/**
 * Details step for a patient who is already signed in: the booking is theirs, so
 * there is nothing to verify and nothing to retype. They confirm who it is for,
 * add a note if they like, and carry on. Only what the account lacks is asked:
 * a name (the appointment can't be registered without one) and, if none is
 * saved, the optional Civil ID.
 */
export function SignedInDetails({
  holdId,
  branchSlug,
  name,
  mobileLast4,
  missing,
  askCivilId,
  initialReason,
  initialFor,
  canSwitch,
}: {
  holdId: string;
  branchSlug?: string;
  name: string | null;
  mobileLast4: string;
  /** Name parts the account doesn't have yet. */
  missing: { first: boolean; last: boolean };
  askCivilId: boolean;
  initialReason: string;
  /** Who the visit is already set to be for, when it isn't the account holder. */
  initialFor: { firstName: string; lastName: string } | null;
  /** "Not you?" is only offered while the time is still just held, before payment. */
  canSwitch: boolean;
}) {
  const t = useT();
  const router = useRouter();
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [civilId, setCivilId] = useState('');
  const [reason, setReason] = useState(initialReason);
  const [forOther, setForOther] = useState(Boolean(initialFor));
  const [otherFirst, setOtherFirst] = useState(initialFor?.firstName ?? '');
  const [otherLast, setOtherLast] = useState(initialFor?.lastName ?? '');
  // Booking for someone else registers them, not the account holder, so the
  // account holder's own name isn't needed for this visit.
  const askOwnName = !forOther && (missing.first || missing.last);
  // The browser's back button reuses a saved copy of this page, so the note the
  // server sends can be older than what was typed. Keep the latest in this tab
  // so coming back from payment shows it, and drop it on "Not you?" so it can't
  // reach the next person on a shared phone.
  const noteKey = `clinic.bookingNote.${holdId}`;
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(noteKey);
      if (saved !== null) setReason(saved);
    } catch {}
  }, [noteKey]);
  function changeReason(value: string) {
    setReason(value);
    try {
      sessionStorage.setItem(noteKey, value);
    } catch {}
  }
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [switching, setSwitching] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    if (civilId.trim()) {
      const checked = validateCivilId(civilId);
      if (!checked.ok) return setError(civilIdErrorMessage(checked.problem, t));
    }
    setLoading(true);
    try {
      if (askOwnName) {
        const res = await fetch('/api/account/name', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ firstName, lastName }),
        });
        if (res.status === 401) return router.refresh(); // signed out meanwhile: the normal form takes over
        if (!res.ok) return setError(t('details.nameRequired'));
      }
      // Best effort, as in the full form: an optional field must not fail the booking.
      if (civilId.trim()) {
        await fetch('/api/account/civil-id', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ civilId }),
        }).catch(() => {});
      }
      const res = await fetch(`/api/booking-holds/${holdId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reason: reason || undefined,
          forPerson: forOther ? { firstName: otherFirst, lastName: otherLast } : null,
        }),
      });
      if (res.status === 401 || res.status === 404) return router.refresh();
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        return setError(data.error === 'hold_expired' ? t('details.holdExpired') : t('details.continueFailed'));
      }
      const query = new URLSearchParams({ holdId });
      if (branchSlug) query.set('branch', branchSlug);
      router.push(`/book/v2/review?${query}`);
    } finally {
      setLoading(false);
    }
  }

  async function notYou() {
    setSwitching(true);
    setError(null);
    try {
      const res = await fetch(`/api/booking-holds/${holdId}/switch-patient`, { method: 'POST' });
      if (!res.ok && res.status !== 401) return setError(t('details.switchFailed'));
      try {
        sessionStorage.removeItem(noteKey);
      } catch {}
      router.refresh(); // signed out now: the page renders the normal form
    } finally {
      setSwitching(false);
    }
  }

  const inputClass = 'h-[48px] w-full rounded-control border bg-surface px-3 text-[14px]';

  return (
    <form onSubmit={submit} className="flex flex-1 flex-col">
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3 rounded-control border bg-surface p-3.5">
          <div className="min-w-0">
            <p className="text-[11.5px] text-muted-foreground">{t('details.bookingAs')}</p>
            <p className="truncate text-[14.5px] font-semibold">{name ?? t('details.yourAccount')}</p>
            <p className="mt-0.5 text-[12px] text-muted-foreground">
              {t('details.mobile')} <span dir="ltr" className="inline-block">•••• {mobileLast4}</span>
            </p>
          </div>
          {canSwitch && (
            <button
              type="button"
              onClick={notYou}
              disabled={switching || loading}
              className="min-h-[44px] shrink-0 rounded-control px-3 text-[13px] font-semibold text-primary hover:bg-tint-teal disabled:opacity-60"
            >
              {switching ? t('details.switching') : t('details.notYou')}
            </button>
          )}
        </div>

        <fieldset className="space-y-2.5">
          <legend className="mb-1.5 text-[12px] font-semibold text-foreground/80">{t('details.forWho')}</legend>
          <div className="grid grid-cols-2 gap-2.5" role="radiogroup" aria-label={t('details.forWho')}>
            {([false, true] as const).map((other) => (
              <button
                key={String(other)}
                type="button"
                role="radio"
                aria-checked={forOther === other}
                onClick={() => setForOther(other)}
                className={`press-scale min-h-[48px] rounded-[13px] border bg-surface px-3 text-[14px] font-semibold ${
                  forOther === other ? 'border-[1.5px] border-primary text-primary' : 'text-foreground hover:bg-muted'
                }`}
              >
                {other ? t('details.forOther') : t('details.forMe')}
              </button>
            ))}
          </div>
          {forOther && (
            <>
              <p className="text-[12.5px] leading-relaxed text-muted-foreground">{t('details.forOtherHint')}</p>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label={t('details.theirFirstName')} htmlFor="other-first">
                  <input id="other-first" required value={otherFirst} onChange={(e) => setOtherFirst(e.target.value)} className={inputClass} />
                </Field>
                <Field label={t('details.theirLastName')} htmlFor="other-last">
                  <input id="other-last" required value={otherLast} onChange={(e) => setOtherLast(e.target.value)} className={inputClass} />
                </Field>
              </div>
            </>
          )}
        </fieldset>

        {askOwnName && (
          <>
            <p className="text-[13px] leading-relaxed text-muted-foreground">{t('details.needName')}</p>
            <div className="grid gap-4 sm:grid-cols-2">
              {missing.first && (
                <Field label={t('details.firstName')} htmlFor="given-name">
                  <input id="given-name" required autoComplete="given-name" value={firstName} onChange={(e) => setFirstName(e.target.value)} className={inputClass} />
                </Field>
              )}
              {missing.last && (
                <Field label={t('details.lastName')} htmlFor="family-name">
                  <input id="family-name" required autoComplete="family-name" value={lastName} onChange={(e) => setLastName(e.target.value)} className={inputClass} />
                </Field>
              )}
            </div>
          </>
        )}

        {askCivilId && (
          <Field label={t('civil.optional')} htmlFor="civil-id" hint={t('civil.hint')}>
            <input
              id="civil-id"
              dir="ltr"
              inputMode="numeric"
              autoComplete="off"
              value={civilId}
              onChange={(e) => setCivilId(e.target.value)}
              placeholder={t('civil.placeholder')}
              className={`${inputClass} tabular-nums tracking-wide`}
            />
          </Field>
        )}

        <Field label={t('details.reason')} htmlFor="reason" optional>
          <textarea
            id="reason"
            rows={3}
            value={reason}
            onChange={(e) => changeReason(e.target.value)}
            placeholder={t('details.reasonPlaceholder')}
            className="w-full rounded-control border bg-surface p-3 text-[14px]"
          />
        </Field>

        <p className="flex gap-2 rounded-control bg-muted p-3 text-[11.5px] leading-relaxed text-muted-foreground">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
          {t('details.slotReservedSignedIn')}
        </p>

        <ErrorMessage message={error} />
      </div>

      <div className="sticky-action-bar -mx-5 mt-6 flex gap-2.5 px-5 pt-3.5 md:-mx-8 md:px-8">
        <SubmitButton loading={loading} loadingLabel={t('details.sending')}>
          {t('common.continue')}
        </SubmitButton>
      </div>
    </form>
  );
}
