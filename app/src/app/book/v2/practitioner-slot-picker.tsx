'use client';
import { useLocale, useT } from '@/lib/i18n/client';
import { intlLocale } from '@/lib/i18n';
import { formatPrice, formatNumber } from '@/lib/utils';
import { policyErrorMessage } from '@/lib/booking/policy-messages';
import { addDays, clinicDayKey, clinicTodayKey, dayKeyToDate, formatClinicTime, formatInClinic } from '@/lib/clinic-time';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { DoctorAvatar } from '@/components/domain/avatar';
import { EmptyState, LoadingState } from '@/components/domain/states';
import { cn, formatCurrency } from '@/lib/utils';
import type { Slot } from '@/lib/data/types';
import type { BookingEntryPath } from '@/lib/booking/selection';

/**
 * Day-and-time picker for one already-chosen doctor, reserving a real
 * `BookingHold` on selection. Shared between the doctor-path (pick doctor →
 * this) and the service-path's "choose another time with this doctor"
 * drill-in from the recommended-doctor list — both name a specific doctor
 * before reserving, so both go through `createPractitionerSelectedBookingHold`
 * (`specialistOpenemrUuid` set), never the blind auto-assign path.
 */
export function PractitionerSlotPicker({
  practitionerUuid,
  practitionerName,
  practitionerSpecialty,
  practitionerPhotoUrl,
  serviceId,
  serviceName,
  departmentId,
  durationMinutes,
  priceMinor,
  currency = 'KWD',
  branchId,
  branchSlug,
  bookingEntryPath,
  onBack,
  backLabel,
  initialDate,
}: {
  practitionerUuid: string;
  practitionerName: string;
  practitionerSpecialty: string;
  practitionerPhotoUrl: string | null;
  serviceId: string;
  serviceName: string;
  departmentId: string;
  durationMinutes: number;
  priceMinor: number;
  currency?: string;
  branchId: string;
  branchSlug: string;
  bookingEntryPath: BookingEntryPath;
  onBack: () => void;
  backLabel?: string;
  /** Opens the week containing this date instead of the current week — used when arriving from a specific day picked on the availability strip. */
  initialDate?: string;
}) {
  const t = useT();
  const locale = useLocale();
  const router = useRouter();
  const [weekStart, setWeekStart] = useState(() => initialDate ?? clinicTodayKey());
  const [selectedDate, setSelectedDate] = useState(() => initialDate ?? clinicTodayKey());
  const [slots, setSlots] = useState<Slot[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reserveError, setReserveError] = useState<string | null>(null);
  const [reserving, setReserving] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  const days = useMemo(() => {
    const list: string[] = [];
    for (let i = 0; i < 7; i++) list.push(addDays(weekStart, i));
    return list;
  }, [weekStart]);

  useEffect(() => {
    let cancelled = false;
    setSlots(null);
    setError(null);
    const to = addDays(weekStart, 6);
    const query = new URLSearchParams({
      practitionerId: practitionerUuid,
      branchId,
      from: weekStart,
      to,
      durationMinutes: String(durationMinutes),
      serviceId,
    });
    fetch(`/api/availability/practitioner?${query}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('failed'))))
      .then((data) => {
        if (!cancelled) setSlots((data.slots ?? []).filter((s: Slot) => s.available));
      })
      .catch(() => {
        if (!cancelled) setError(t('book.err.loadAvailability'));
      });
    return () => {
      cancelled = true;
    };
  }, [practitionerUuid, branchId, durationMinutes, serviceId, weekStart, refreshKey, t]);

  const byDate = useMemo(() => {
    const m = new Map<string, Slot[]>();
    for (const s of slots ?? []) {
      const d = clinicDayKey(s.start);
      const arr = m.get(d) ?? [];
      arr.push(s);
      m.set(d, arr);
    }
    return m;
  }, [slots]);

  const today = clinicTodayKey();
  const daySlots = useMemo(() => byDate.get(selectedDate) ?? [], [byDate, selectedDate]);

  // Opening on a day with nothing bookable (today, or one the booking window
  // rules out) showed an empty state while the next day was full. Land on the
  // first open day of the loaded week instead; days the patient taps stay put,
  // since those are only selectable when they have times.
  useEffect(() => {
    if (!slots || byDate.has(selectedDate)) return;
    const firstOpen = [...byDate.keys()].sort()[0];
    if (firstOpen) setSelectedDate(firstOpen);
  }, [slots, byDate, selectedDate]);

  function shift(deltaDays: number) {
    const next = addDays(weekStart, deltaDays);
    setWeekStart(next);
    setSelectedDate(next);
  }

  async function reserve(slot: Slot) {
    setReserving(true);
    setReserveError(null);
    try {
      const res = await fetch('/api/booking-holds', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          serviceId,
          departmentId,
          branchId,
          specialistOpenemrUuid: practitionerUuid,
          start: slot.start,
          end: slot.end,
          bookingEntryPath,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setReserveError(
          policyErrorMessage(data, locale) ??
          (data.error === 'no_availability'
            ? t('book.err.slotTaken')
            : t('book.err.reserve')),
        );
        setRefreshKey((k) => k + 1);
        return;
      }
      router.push(`/book/v2/details?holdId=${data.holdId}&branch=${branchSlug}`);
    } finally {
      setReserving(false);
    }
  }

  return (
    <div className="space-y-4">
      <button
        type="button"
        onClick={onBack}
        className="flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
      >
        <ChevronLeft className="h-4 w-4 rtl:rotate-180" /> {backLabel ?? t('book.changeService')}
      </button>

      <Card>
        <CardContent className="flex items-center gap-3.5 pt-5">
          <DoctorAvatar name={practitionerName} specialty={practitionerSpecialty} photoUrl={practitionerPhotoUrl} size={40} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">{practitionerName}</p>
            <p className="truncate text-xs text-muted-foreground">{serviceName}</p>
          </div>
          <p className="shrink-0 text-sm font-semibold tabular-nums">{formatPrice(priceMinor, currency, locale)}</p>
        </CardContent>
      </Card>

      <div className="flex items-stretch gap-2">
        <button
          type="button"
          onClick={() => shift(-7)}
          aria-label={t('book.prevWeek')}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md border press-scale hover:bg-muted"
        >
          <ChevronLeft className="h-4 w-4 rtl:rotate-180" />
        </button>
        <div className="grid flex-1 grid-cols-7 gap-1.5">
          {days.map((d) => {
            const count = (byDate.get(d) ?? []).length;
            const active = d === selectedDate;
            const isToday = d === today;
            const date = dayKeyToDate(d);
            const disabled = slots !== null && count === 0;
            return (
              <button
                key={d}
                type="button"
                onClick={() => !disabled && setSelectedDate(d)}
                disabled={disabled}
                aria-pressed={active}
                className={cn(
                  'flex flex-col items-center rounded-lg border px-2 py-2.5 text-center transition-all',
                  active && !disabled && 'border-primary bg-primary/10 text-primary shadow-sm',
                  !active && !disabled && 'hover:border-primary/40 hover:bg-muted',
                  disabled && 'cursor-not-allowed opacity-50',
                )}
              >
                <span className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                  {formatInClinic(date, { weekday: 'short' }, intlLocale(locale))}
                </span>
                <span className="mt-0.5 text-lg font-semibold leading-none tabular-nums">{formatNumber(Number(d.slice(8)), locale)}</span>
                {isToday && (
                  <span className="mt-1 text-[9px] font-semibold uppercase tracking-widest text-primary">{t('common.today')}</span>
                )}
                {!isToday && slots !== null && (
                  <span className="mt-1 text-[10px] tabular-nums text-muted-foreground">
                    {count > 0 ? t('picker.open', { n: formatNumber(count, locale) }) : '—'}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={() => shift(7)}
          aria-label={t('book.nextWeek')}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md border press-scale hover:bg-muted"
        >
          <ChevronRight className="h-4 w-4 rtl:rotate-180" />
        </button>
      </div>

      {reserveError && (
        <p role="alert" className="rounded-control border border-[#EBCFCB] bg-[#F7E5E3] px-3 py-2.5 text-[12.5px] text-[#8A2E24]">
          {reserveError}
        </p>
      )}

      <Card className="p-4">
        {error ? (
          <p className="p-4 text-center text-sm text-red-600" role="alert">
            {error}
          </p>
        ) : slots === null ? (
          <LoadingState label={t('book.findingTimes')} />
        ) : daySlots.length === 0 ? (
          <EmptyState
            title={t('book.noSlotsDay')}
            description={t('book.noSlotsDayDesc')}
          />
        ) : (
          <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4 md:grid-cols-6">
            {daySlots.map((s) => {
              const label = formatClinicTime(s.start, intlLocale(locale));
              return (
                <button
                  key={s.start}
                  type="button"
                  disabled={reserving}
                  onClick={() => reserve(s)}
                  className="flex h-10 items-center justify-center rounded-md border bg-card text-sm font-medium tabular-nums text-foreground press-scale hover:border-primary hover:bg-primary hover:text-primary-foreground hover:shadow-sm disabled:opacity-60"
                >
                  {label}
                </button>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}
