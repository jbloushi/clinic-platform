'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { LoadingState } from '@/components/domain/states';
import { policyErrorMessage } from '@/lib/booking/policy-messages';
import { useLocale, useT } from '@/lib/i18n/client';

/**
 * Turns "this doctor, this service, this time" into a real booking hold and
 * moves on to the normal details → review → payment steps. Doctor-profile and
 * follow-up bookings go through here so they obey the same booking policies and
 * required online payment as every other route in.
 */
export function StartHold({
  serviceId,
  departmentId,
  branchId,
  branchSlug,
  practitionerId,
  start,
  end,
  followUpFromBookingId,
  backHref,
}: {
  serviceId: string;
  departmentId: string;
  branchId: string;
  branchSlug: string;
  practitionerId: string;
  start: string;
  end: string;
  followUpFromBookingId?: string;
  backHref: string;
}) {
  const t = useT();
  const locale = useLocale();
  const router = useRouter();
  const started = useRef(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    (async () => {
      try {
        const res = await fetch('/api/booking-holds', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            serviceId,
            departmentId,
            branchId,
            specialistOpenemrUuid: practitionerId,
            start,
            end,
            bookingEntryPath: 'DOCTOR_PATH',
            followUpFromBookingId,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setError(
            policyErrorMessage(data, locale) ??
              (data.error === 'no_availability' ? t('book.err.slotTaken') : t('book.err.reserve')),
          );
          return;
        }
        router.replace(`/book/v2/details?holdId=${data.holdId}&branch=${branchSlug}`);
      } catch {
        setError(t('actions.offline'));
      }
    })();
  }, [serviceId, departmentId, branchId, branchSlug, practitionerId, start, end, followUpFromBookingId, router, locale, t]);

  if (error) {
    return (
      <div className="space-y-4">
        <p role="alert" className="rounded-control border border-[#EBCFCB] bg-[#F7E5E3] px-3 py-2.5 text-[12.5px] text-[#8A2E24]">
          {error}
        </p>
        <Link href={backHref} className="text-[13px] font-semibold text-primary hover:underline">
          {t('direct.backToDoctor')}
        </Link>
      </div>
    );
  }
  return <LoadingState label={t('direct.starting')} />;
}
