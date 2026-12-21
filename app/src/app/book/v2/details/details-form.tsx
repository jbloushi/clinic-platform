'use client';
import { useLocale, useT } from '@/lib/i18n/client';
import { otpErrorMessage } from '@/lib/auth/otp-messages';

import { useState } from 'react';
import { civilIdErrorMessage } from '@/components/domain/civil-id-error';
import { validateCivilId } from '@/lib/civil-id';
import { useRouter } from 'next/navigation';
import { ShieldCheck } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Identity step: OTP verifies who the patient is, then `PATCH
 * /api/booking-holds/[id]` attaches that identity to the already-reserved
 * hold. The hold exists (and its slot is locked) before this runs — identity
 * is layered on afterwards, not a precondition for reserving the time.
 */
export function DetailsForm({ holdId, branchSlug }: { holdId: string; branchSlug?: string }) {
  const t = useT();
  const locale = useLocale();
  const router = useRouter();
  const [step, setStep] = useState<'details' | 'code'>('details');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [mobile, setMobile] = useState('');
  const [reason, setReason] = useState('');
  const [civilId, setCivilId] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function requestOtp(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    // Optional, but if it's there it must be right — catch a typo now, not at the desk.
    if (civilId.trim()) {
      const checked = validateCivilId(civilId);
      if (!checked.ok) return setError(civilIdErrorMessage(checked.problem, t));
    }
    setLoading(true);
    try {
      const res = await fetch('/api/auth/patient/request-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mobile }),
      });
      if (!res.ok) {
        setError(otpErrorMessage(await res.json().catch(() => ({})), 'request', locale));
        return;
      }
      setCode('');
      setStep('code');
    } finally {
      setLoading(false);
    }
  }

  async function verifyAndContinue(event: React.FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const verifyRes = await fetch('/api/auth/patient/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mobile, code, firstName, lastName }),
      });
      if (!verifyRes.ok) {
        setError(otpErrorMessage(await verifyRes.json().catch(() => ({})), 'verify', locale));
        return;
      }

      // Best effort: the booking must not fail because of an optional field; the
      // patient can add it from their profile if this didn't go through.
      if (civilId.trim()) {
        await fetch('/api/account/civil-id', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ civilId }),
        }).catch(() => {});
      }

      const patchRes = await fetch(`/api/booking-holds/${holdId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: reason || undefined }),
      });
      if (!patchRes.ok) {
        const data = await patchRes.json().catch(() => ({}));
        setError(
          data.error === 'hold_expired'
            ? t('details.holdExpired')
            : t('details.continueFailed'),
        );
        return;
      }

      const query = new URLSearchParams({ holdId });
      if (branchSlug) query.set('branch', branchSlug);
      router.push(`/book/v2/review?${query}`);
    } finally {
      setLoading(false);
    }
  }

  const [sentBefore, sentAfter] = t('details.sentTo', { mobile: '\u0000' }).split('\u0000');

  return (
    <div className="flex flex-1 flex-col">
      {step === 'details' && (
        <form onSubmit={requestOtp} className="flex flex-1 flex-col">
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t('details.firstName')} htmlFor="given-name">
                <input
                  id="given-name"
                  required
                  autoComplete="given-name"
                  value={firstName}
                  onChange={(event) => setFirstName(event.target.value)}
                  className="h-[48px] w-full rounded-control border bg-surface px-3 text-[14px]"
                />
              </Field>
              <Field label={t('details.lastName')} htmlFor="family-name">
                <input
                  id="family-name"
                  required
                  autoComplete="family-name"
                  value={lastName}
                  onChange={(event) => setLastName(event.target.value)}
                  className="h-[48px] w-full rounded-control border bg-surface px-3 text-[14px]"
                />
              </Field>
            </div>

            <Field
              label={t('details.mobile')}
              htmlFor="mobile"
              hint={t('details.mobileHint')}
            >
              <div dir="ltr" className="flex items-center gap-2 rounded-control border border-[1.5px] border-primary bg-surface px-3 focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2">
                <span className="shrink-0 text-[14px] text-muted-foreground" aria-hidden>
                  +965
                </span>
                <input
                  id="mobile"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel-national"
                  required
                  value={mobile}
                  onChange={(event) => setMobile(event.target.value)}
                  placeholder="6 000 0000"
                  className="h-[48px] min-w-0 flex-1 bg-transparent text-[14px] outline-none"
                />
              </div>
            </Field>

            <Field label={t('civil.optional')} htmlFor="civil-id" hint={t('civil.hint')}>
              <input
                id="civil-id"
                dir="ltr"
                inputMode="numeric"
                autoComplete="off"
                value={civilId}
                onChange={(event) => setCivilId(event.target.value)}
                placeholder={t('civil.placeholder')}
                className="h-[48px] w-full rounded-control border bg-surface px-3 text-[14px] tabular-nums tracking-wide"
              />
            </Field>

            <Field label={t('details.reason')} htmlFor="reason" optional>
              <textarea
                id="reason"
                rows={3}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                placeholder={t('details.reasonPlaceholder')}
                className="w-full rounded-control border bg-surface p-3 text-[14px]"
              />
            </Field>

            <p className="flex gap-2 rounded-control bg-muted p-3 text-[11.5px] leading-relaxed text-muted-foreground">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
              {t('details.slotReserved')}
            </p>

            <ErrorMessage message={error} />
          </div>

          <div className="sticky-action-bar -mx-5 mt-6 flex gap-2.5 px-5 pt-3.5 md:-mx-8 md:px-8">
            <SubmitButton loading={loading} loadingLabel={t('details.sending')}>
              {t('common.continue')}
            </SubmitButton>
          </div>
        </form>
      )}

      {step === 'code' && (
        <form onSubmit={verifyAndContinue} className="flex flex-1 flex-col">
          <div className="space-y-4">
            <p className="text-[13.5px] leading-relaxed text-muted-foreground">
              {sentBefore}
              <span dir="ltr" className="inline-block font-semibold text-foreground">+965 {mobile}</span>
              {sentAfter}
            </p>
            <Field label={t('details.code')} htmlFor="otp">
              <input
                id="otp"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                pattern="\d{6}"
                required
                value={code}
                onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))}
                className="h-[56px] w-full rounded-control border bg-surface text-center font-editorial text-[24px] tracking-[0.4em] tabular-nums"
              />
            </Field>
            <ErrorMessage message={error} />
          </div>

          <div className="sticky-action-bar -mx-5 mt-6 flex gap-2.5 px-5 pt-3.5 md:-mx-8 md:px-8">
            <button
              type="button"
              onClick={() => {
                setError(null);
                setStep('details');
              }}
              disabled={loading}
              className="press-scale flex min-h-[48px] items-center justify-center rounded-[13px] border bg-surface px-5 text-[14px] font-semibold disabled:opacity-60"
            >
              {t('common.back')}
            </button>
            <SubmitButton loading={loading} loadingLabel={t('details.verifying')}>
              {t('details.verify')}
            </SubmitButton>
          </div>
        </form>
      )}
    </div>
  );
}

export function Field({
  label,
  htmlFor,
  hint,
  optional,
  children,
}: {
  label: string;
  htmlFor?: string;
  hint?: string;
  optional?: boolean;
  children: React.ReactNode;
}) {
  const t = useT();
  return (
    <div>
      <label htmlFor={htmlFor} className="mb-1.5 block text-[12px] font-semibold text-foreground/80">
        {label}
        {optional && <span className="ms-1 font-normal text-muted-foreground">{t('details.optional')}</span>}
      </label>
      {children}
      {hint && <p className="mt-1.5 text-[11.5px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function SubmitButton({ loading, loadingLabel, children }: { loading: boolean; loadingLabel: string; children: React.ReactNode }) {
  return (
    <button
      type="submit"
      disabled={loading}
      className="press-scale flex min-h-[48px] flex-1 items-center justify-center rounded-[13px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
    >
      {loading ? loadingLabel : children}
    </button>
  );
}

export function ErrorMessage({ message, className }: { message: string | null; className?: string }) {
  if (!message) return null;
  return (
    <p
      role="alert"
      className={cn(
        'rounded-control border border-[#EBCFCB] bg-[#F7E5E3] px-3 py-2.5 text-[12.5px] text-[#8A2E24]',
        className,
      )}
    >
      {message}
    </p>
  );
}
