'use client';
import { useLocale, useT } from '@/lib/i18n/client';
import { policyErrorMessage } from '@/lib/booking/policy-messages';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { cn } from '@/lib/utils';

/**
 * Cancel / reschedule footer for a patient's own appointment.
 *
 * Cancelling asks for confirmation inline rather than in a dialog: the question
 * belongs to this one card, and a modal would hide which visit is being called
 * off. Reschedule navigates to the specialist's calendar with the booking in
 * tow — the slot picker is the same one used for a first booking, so there's
 * one place where times get chosen.
 *
 * The rules come in already worded: `notes` says what can still be changed and
 * until when, and an action the policy has closed isn't offered at all, so
 * nobody commits to a change only to be refused. The API still enforces them —
 * a page left open past the cutoff is refused there and refreshed.
 */
export function AppointmentActions({
  bookingId,
  rescheduleHref,
  canCancel = true,
  notes = [],
  refundNote,
  contact,
  pay,
}: {
  bookingId: string;
  /** Omit when the policy no longer allows moving this visit. */
  rescheduleHref?: string;
  /** False once the policy no longer allows cancelling online. */
  canCancel?: boolean;
  /** The change rules for this visit, in the reader's language. */
  notes?: string[];
  /** What the patient gets back, shown before they confirm a cancellation. */
  refundNote?: string;
  /** How to reach the branch about a change that is closed online. */
  contact?: { label: string; href: string };
  /** An unpaid visit still inside its payment window: the primary action. */
  pay?: { href: string; label: string };
}) {
  const t = useT();
  const locale = useLocale();
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [cancelled, setCancelled] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function cancel() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/bookings/${bookingId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'cancel' }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(
          policyErrorMessage(data, locale) ??
            (data.error === 'already_started' ? t('actions.alreadyStarted') : t('actions.cancelFailed')),
        );
        // The cutoff passed while the page was open: reload the rules it shows.
        if (data.error === 'policy_violation') router.refresh();
        return;
      }
      // Say so locally straight away. router.refresh() re-renders the server
      // component that owns this card, but that round-trip is slow enough that
      // the row would otherwise still read "Confirmed" after the patient
      // cancelled it — the one moment they most need to be sure it worked.
      setCancelled(true);
      setConfirming(false);
      router.refresh();
    } catch {
      setError(t('actions.offline'));
    } finally {
      setBusy(false);
    }
  }

  if (cancelled) {
    return (
      <p className="px-4 py-3.5 text-[13px] font-semibold text-muted-foreground">
        {t('actions.cancelled')}
      </p>
    );
  }

  if (confirming && canCancel) {
    return (
      <div className="p-[15px]">
        <p className="text-[13px] font-semibold">{t('actions.cancelQ')}</p>
        <p className="mt-1 text-[12px] leading-relaxed text-muted-foreground">
          {t('actions.cancelNote')}
        </p>
        {refundNote && <p className="mt-1.5 text-[12.5px] font-semibold leading-relaxed">{refundNote}</p>}
        {error && (
          <p role="alert" className="mt-2.5 text-[12px] font-medium text-[#8A2E24]">
            {error}
          </p>
        )}
        <div className="mt-3 flex gap-2.5">
          <button
            type="button"
            onClick={() => {
              setConfirming(false);
              setError(null);
            }}
            disabled={busy}
            className="press-scale flex min-h-[44px] flex-1 items-center justify-center rounded-control border bg-surface px-4 text-[13px] font-semibold disabled:opacity-60"
          >
            {t('actions.keep')}
          </button>
          <button
            type="button"
            onClick={cancel}
            disabled={busy}
            className="press-scale flex min-h-[44px] flex-1 items-center justify-center rounded-control bg-[#8A2E24] px-4 text-[13px] font-semibold text-white hover:bg-[#7a2820] disabled:opacity-60"
          >
            {busy ? t('actions.cancelling') : t('actions.yesCancel')}
          </button>
        </div>
      </div>
    );
  }

  const hasActions = Boolean(rescheduleHref) || canCancel;

  return (
    <div>
      {pay && (
        <div className="p-[15px] pb-0">
          <Link
            href={pay.href}
            className="press-scale flex min-h-[48px] w-full items-center justify-center rounded-control bg-primary px-4 text-[14px] font-semibold text-primary-foreground hover:bg-primary/90"
          >
            {pay.label}
          </Link>
        </div>
      )}
      {(notes.length > 0 || contact) && (
        <div className="px-[15px] py-3 text-[12.5px] leading-relaxed text-foreground/80">
          {notes.map((note) => (
            <p key={note}>{note}</p>
          ))}
          {contact && (
            <Link href={contact.href} className="inline-flex min-h-[44px] items-center font-semibold text-primary hover:underline">
              {contact.label}
            </Link>
          )}
        </div>
      )}
      {hasActions && (
        <div className={cn('flex', (notes.length > 0 || contact) && 'border-t border-muted')}>
          {rescheduleHref && (
            <Link
              href={rescheduleHref}
              className={cn(
                'flex min-h-[48px] flex-1 items-center justify-center px-3 text-[13px] font-semibold text-primary hover:bg-tint-teal',
                canCancel && 'border-e border-muted',
              )}
            >
              {t('actions.reschedule')}
            </Link>
          )}
          {canCancel && (
            <button
              type="button"
              onClick={() => setConfirming(true)}
              className="flex min-h-[48px] flex-1 items-center justify-center px-3 text-[13px] font-semibold text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              {t('actions.cancel')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
