'use client';
import { useLocale, useT } from '@/lib/i18n/client';
import { intlLocale } from '@/lib/i18n';
import type { TFunction } from '@/lib/i18n/translate';
import { policyErrorMessage } from '@/lib/booking/policy-messages';
import { addDays, clinicDayKey, clinicHour, clinicTodayKey, dayKeyToDate, formatClinicTime, formatInClinic } from '@/lib/clinic-time';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronLeft, ChevronRight, Sun, Sunrise, Sunset } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { EmptyState, LoadingState } from '@/components/domain/states';
import { cn, formatPrice, formatNumber } from '@/lib/utils';
import type { Slot } from '@/lib/data/types';
import { DoctorRecommendationStep } from './doctor-recommendation';

export type ServiceOpt = { id: string; name: string; durationMinutes: number; priceMinor: number; currency: string };

/**
 * Service-path booking: pick a service, then a doctor (recommended first,
 * sorted by soonest availability) or the earliest time blind — the two
 * co-exist because `PractitionerOffering.allowPatientChoice` decides,
 * per-service, whether naming a doctor is even possible. When no offering for
 * a service allows patient choice, this falls back to a blind, auto-assign
 * union of everyone's slots (`/api/availability/bulk`), never asking for a
 * doctor the patient couldn't actually pick.
 */
export function ServiceFlow({
  branchSlug,
  branchId,
  services,
  initialServiceId,
}: {
  branchSlug: string;
  branchId: string;
  services: ServiceOpt[];
  initialServiceId?: string;
}) {
  const [selectedService, setSelectedService] = useState<ServiceOpt | null>(
    () => services.find((s) => s.id === initialServiceId) ?? null,
  );
  const [blind, setBlind] = useState(false);
  const onBackToBlind = useCallback(() => setBlind(true), []);

  if (!selectedService) {
    return <ServicePicker services={services} onSelect={(s) => { setBlind(false); setSelectedService(s); }} />;
  }
  if (!blind) {
    return (
      <DoctorRecommendationStep
        service={selectedService}
        branchSlug={branchSlug}
        branchId={branchId}
        onBackToBlind={onBackToBlind}
        onChangeService={() => setSelectedService(null)}
      />
    );
  }
  return (
    <SlotPicker
      service={selectedService}
      branchSlug={branchSlug}
      branchId={branchId}
      onChangeService={() => setSelectedService(null)}
    />
  );
}

function ServicePicker({ services, onSelect }: { services: ServiceOpt[]; onSelect: (s: ServiceOpt) => void }) {
  const t = useT();
  const locale = useLocale();
  if (services.length === 0) {
    return (
      <Card>
        <CardContent className="p-0">
          <EmptyState title={t('book.noServices')} description={t('book.noServicesDesc')} />
        </CardContent>
      </Card>
    );
  }
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {services.map((s) => (
        <button
          key={s.id}
          type="button"
          onClick={() => onSelect(s)}
          className="flex min-h-[44px] items-center justify-between rounded-lg border bg-card p-4 text-start transition-all press-scale hover:border-primary/40 hover:shadow-sm"
        >
          <div className="min-w-0">
            <p className="text-sm font-semibold">{s.name}</p>
            <p className="text-xs text-muted-foreground tabular-nums">{t('common.minutes', { n: s.durationMinutes })}</p>
          </div>
          <p className="ms-3 shrink-0 text-sm font-semibold tabular-nums">{formatPrice(s.priceMinor, s.currency, locale)}</p>
        </button>
      ))}
    </div>
  );
}

/**
 * Blind aggregated slot grid — no named doctor, auto-assigned at reserve
 * time. Exported so the department flow's date-range step can reuse it as
 * the fallback when a service has no offering that allows a patient to pick
 * a doctor by name.
 */
export function SlotPicker({
  service,
  branchSlug,
  branchId,
  onChangeService,
}: {
  service: ServiceOpt;
  branchSlug: string;
  branchId: string;
  onChangeService: () => void;
}) {
  const t = useT();
  const locale = useLocale();
  const router = useRouter();
  const [weekStart, setWeekStart] = useState(() => clinicTodayKey());
  const [selectedDate, setSelectedDate] = useState(weekStart);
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
      serviceId: service.id,
      branchId,
      from: weekStart,
      to,
    });
    fetch(`/api/availability/bulk?${query}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('failed'))))
      .then((data) => {
        if (!cancelled) setSlots(data.slots ?? []);
      })
      .catch(() => {
        if (!cancelled) setError(t('book.err.loadAvailability'));
      });
    return () => {
      cancelled = true;
    };
  }, [service.id, branchId, weekStart, refreshKey, t]);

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
  const buckets = useMemo(() => bucketSlots(daySlots, t), [daySlots, t]);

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
          serviceId: service.id,
          branchId,
          start: slot.start,
          end: slot.end,
          bookingEntryPath: 'SERVICE_PATH',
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
        // The taken slot is stale data now — refetch so it drops off the grid
        // instead of leaving a dead button the patient can only fail on again.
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
        onClick={onChangeService}
        className="flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
      >
        <ChevronLeft className="h-4 w-4 rtl:rotate-180" /> {t('book.changeService')}
      </button>

      <Card>
        <CardContent className="flex items-center justify-between gap-3 pt-5">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{service.name}</p>
            <p className="text-xs text-muted-foreground tabular-nums">{t('common.minutes', { n: service.durationMinutes })}</p>
          </div>
          <p className="shrink-0 text-sm font-semibold tabular-nums">
            {formatPrice(service.priceMinor, service.currency, locale)}
          </p>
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
          <div className="space-y-4">
            {buckets.map(
              (b) =>
                b.slots.length > 0 && (
                  <div key={b.key}>
                    <div className="mb-2 flex items-center gap-2">
                      <b.icon className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
                      <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        {b.label}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4 md:grid-cols-6">
                      {b.slots.map((s) => {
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
                  </div>
                ),
            )}
          </div>
        )}
      </Card>
    </div>
  );
}

function bucketSlots(slots: Slot[], t: TFunction) {
  const morning: Slot[] = [];
  const afternoon: Slot[] = [];
  const evening: Slot[] = [];
  for (const s of slots) {
    const h = clinicHour(s.start);
    if (h < 12) morning.push(s);
    else if (h < 17) afternoon.push(s);
    else evening.push(s);
  }
  return [
    { key: 'morning', label: t('picker.morning'), icon: Sunrise, slots: morning },
    { key: 'afternoon', label: t('picker.afternoon'), icon: Sun, slots: afternoon },
    { key: 'evening', label: t('picker.evening'), icon: Sunset, slots: evening },
  ];
}
