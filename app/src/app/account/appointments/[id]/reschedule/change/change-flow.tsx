'use client';
import { useLocale, useT } from '@/lib/i18n/client';
import { policyErrorMessage } from '@/lib/booking/policy-messages';
import { addDays, clinicDayKey, clinicTodayKey, dayKeyToDate, formatClinicTime, formatInClinic } from '@/lib/clinic-time';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { DoctorAvatar } from '@/components/domain/avatar';
import { EmptyState, LoadingState } from '@/components/domain/states';
import { cn, formatPrice, formatNumber } from '@/lib/utils';
import { intlLocale } from '@/lib/i18n';
import type { Slot } from '@/lib/data/types';

type BranchOption = { id: string; name: string };
type ServiceOption = { id: string; name: string; durationMinutes: number; priceMinor: number; currency: string };
type DoctorOption = {
  uuid: string;
  departmentId: string;
  name: string;
  specialty: string;
  photoUrl: string | null;
};

type DoctorMode = 'same' | 'auto' | 'choose';

export function ChangeFlow({
  bookingId,
  currentBranchId,
  currentServiceId,
  currentPractitionerId,
  currentServiceName,
  currentPractitionerName,
  currentBranchName,
  branches,
}: {
  bookingId: string;
  currentBranchId: string | null;
  currentServiceId: string;
  currentPractitionerId: string;
  currentServiceName: string | null;
  currentPractitionerName: string | null;
  currentBranchName: string | null;
  branches: BranchOption[];
}) {
  const t = useT();
  const locale = useLocale();
  const router = useRouter();

  const [branchId, setBranchId] = useState(currentBranchId ?? branches[0]?.id ?? '');
  const [services, setServices] = useState<ServiceOption[] | null>(null);
  const [serviceId, setServiceId] = useState(currentServiceId);

  const [doctors, setDoctors] = useState<DoctorOption[] | null>(null);
  const [doctorMode, setDoctorMode] = useState<DoctorMode>('same');
  const [chosenDoctorUuid, setChosenDoctorUuid] = useState('');

  const [weekStart, setWeekStart] = useState(() => clinicTodayKey());
  const [selectedDate, setSelectedDate] = useState(weekStart);
  const [slots, setSlots] = useState<Slot[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [reserving, setReserving] = useState(false);

  // Reload the service list whenever the branch changes; the previously
  // selected service may not be offered at the new branch at all.
  useEffect(() => {
    let cancelled = false;
    setServices(null);
    fetch(`/api/services/for-branch?branchId=${branchId}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('failed'))))
      .then((data) => {
        if (cancelled) return;
        const list: ServiceOption[] = data.services ?? [];
        setServices(list);
        if (!list.some((s) => s.id === serviceId)) setServiceId(list[0]?.id ?? '');
      })
      .catch(() => {
        if (!cancelled) setServices([]);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [branchId]);

  // Reload the doctor list whenever branch or service changes.
  useEffect(() => {
    if (!serviceId) {
      setDoctors([]);
      return;
    }
    let cancelled = false;
    setDoctors(null);
    fetch(`/api/availability/doctors-for-service?serviceId=${serviceId}&branchId=${branchId}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('failed'))))
      .then((data) => {
        if (!cancelled) setDoctors(data.doctors ?? []);
      })
      .catch(() => {
        if (!cancelled) setDoctors([]);
      });
    return () => {
      cancelled = true;
    };
  }, [serviceId, branchId]);

  const currentDoctorStillOffersThis = doctors?.some((d) => d.uuid === currentPractitionerId) ?? false;
  useEffect(() => {
    if (doctors !== null && doctorMode === 'same' && !currentDoctorStillOffersThis) {
      setDoctorMode('auto');
    }
  }, [doctors, doctorMode, currentDoctorStillOffersThis]);

  const service = services?.find((s) => s.id === serviceId) ?? null;
  const targetDoctorUuid =
    doctorMode === 'same' ? currentPractitionerId : doctorMode === 'choose' ? chosenDoctorUuid : null;
  const targetDoctor = doctors?.find((d) => d.uuid === targetDoctorUuid) ?? null;

  const days = useMemo(() => {
    const list: string[] = [];
    for (let i = 0; i < 7; i++) list.push(addDays(weekStart, i));
    return list;
  }, [weekStart]);

  // Load slots once a service and (if a doctor is required) a doctor are settled.
  useEffect(() => {
    if (!service || !branchId) {
      setSlots(null);
      return;
    }
    if (doctorMode !== 'auto' && !targetDoctorUuid) {
      setSlots(null);
      return;
    }
    let cancelled = false;
    setSlots(null);
    setLoadError(null);
    const to = addDays(weekStart, 6);
    const toStr = to;

    const url =
      doctorMode === 'auto'
        ? `/api/availability/bulk?serviceId=${serviceId}&branchId=${branchId}&from=${weekStart}&to=${toStr}`
        : `/api/availability/practitioner?practitionerId=${targetDoctorUuid}&branchId=${branchId}&from=${weekStart}&to=${toStr}&durationMinutes=${service.durationMinutes}&serviceId=${serviceId}`;

    fetch(url)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('failed'))))
      .then((data) => {
        if (!cancelled) setSlots((data.slots ?? []).filter((s: Slot) => s.available));
      })
      .catch(() => {
        if (!cancelled) setLoadError(t('book.err.loadAvailability'));
      });
    return () => {
      cancelled = true;
    };
  }, [service, branchId, serviceId, doctorMode, targetDoctorUuid, weekStart, t]);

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
  const daySlots = byDate.get(selectedDate) ?? [];

  function shift(deltaDays: number) {
    const next = addDays(weekStart, deltaDays);
    setWeekStart(next);
    setSelectedDate(next);
  }

  async function reserve(slot: Slot) {
    setReserving(true);
    setSubmitError(null);
    try {
      const body: Record<string, unknown> = {
        start: slot.start,
        end: slot.end,
        branchId,
        serviceId,
      };
      if (doctorMode === 'auto') {
        body.specialistOpenemrUuid = null;
      } else if (targetDoctor) {
        body.specialistOpenemrUuid = targetDoctor.uuid;
        body.departmentId = targetDoctor.departmentId;
      }

      const res = await fetch(`/api/booking-holds/${bookingId}/reschedule`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSubmitError(
          policyErrorMessage(data, locale) ??
            (data.error === 'no_availability'
              ? t('change.taken')
              : data.error === 'no_op'
                ? t('change.noOp')
                : t('change.failed')),
        );
        return;
      }
      if (data.paymentRequired) {
        router.push(`/book/v2/review?holdId=${data.holdId}`);
      } else {
        router.push(`/book/confirmed?id=${data.holdId}`);
      }
      router.refresh();
    } finally {
      setReserving(false);
    }
  }

  return (
    <div className="space-y-5">
      <Card>
        <CardContent className="pt-5 text-[13px] text-muted-foreground">
          {t('change.currently')} <span className="font-semibold text-foreground">{currentServiceName ?? t('change.thisService')}</span>{' '}
          {t('change.with')} <span className="font-semibold text-foreground">{currentPractitionerName ?? t('resched.yourSpecialist')}</span>{' '}
          {t('change.at')} <span className="font-semibold text-foreground">{currentBranchName ?? t('change.theClinic')}</span>.
        </CardContent>
      </Card>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor="rc-branch">{t('change.branch')}</Label>
          <select
            id="rc-branch"
            className="h-9 w-full rounded-md border bg-background px-2 text-sm"
            value={branchId}
            onChange={(e) => setBranchId(e.target.value)}
          >
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="rc-service">{t('change.service')}</Label>
          <select
            id="rc-service"
            className="h-9 w-full rounded-md border bg-background px-2 text-sm"
            value={serviceId}
            onChange={(e) => setServiceId(e.target.value)}
            disabled={services === null}
          >
            {services === null && <option>{t('common.loading')}</option>}
            {services?.length === 0 && <option value="">{t('change.noServices')}</option>}
            {services?.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} · {formatPrice(s.priceMinor, s.currency, locale)}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="space-y-2">
        <Label>{t('change.doctor')}</Label>
        <div className="grid gap-2 sm:grid-cols-3">
          <DoctorModeOption
            label={t('change.sameDoctor')}
            active={doctorMode === 'same'}
            disabled={doctors !== null && !currentDoctorStillOffersThis}
            onSelect={() => setDoctorMode('same')}
          />
          <DoctorModeOption
            label={t('change.clinicChooses')}
            active={doctorMode === 'auto'}
            onSelect={() => setDoctorMode('auto')}
          />
          <DoctorModeOption
            label={t('change.chooseDoctor')}
            active={doctorMode === 'choose'}
            onSelect={() => setDoctorMode('choose')}
          />
        </div>
        {doctorMode === 'choose' && (
          <div className="grid gap-2 pt-1 sm:grid-cols-2">
            {doctors === null ? (
              <LoadingState label={t('change.findingDoctors')} />
            ) : doctors.length === 0 ? (
              <p className="text-xs text-muted-foreground">{t('change.noSelectable')}</p>
            ) : (
              doctors.map((d) => (
                <button
                  key={d.uuid}
                  type="button"
                  onClick={() => setChosenDoctorUuid(d.uuid)}
                  className={cn(
                    'flex items-center gap-2.5 rounded-md border p-2.5 text-start press-scale',
                    chosenDoctorUuid === d.uuid ? 'border-[1.5px] border-primary' : 'hover:bg-muted',
                  )}
                >
                  <DoctorAvatar name={d.name} specialty={d.specialty} photoUrl={d.photoUrl} size={34} />
                  <span className="min-w-0">
                    <span className="block truncate text-[13px] font-semibold">{d.name}</span>
                    <span className="block truncate text-[11px] text-muted-foreground">{d.specialty}</span>
                  </span>
                </button>
              ))
            )}
          </div>
        )}
      </div>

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
                {isToday && <span className="mt-1 text-[9px] font-semibold uppercase tracking-widest text-primary">{t('common.today')}</span>}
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

      {submitError && (
        <p role="alert" className="rounded-control border border-[#EBCFCB] bg-[#F7E5E3] px-3 py-2.5 text-[12.5px] text-[#8A2E24]">
          {submitError}
        </p>
      )}

      <Card className="p-4">
        {loadError ? (
          <p className="p-4 text-center text-sm text-red-600" role="alert">
            {loadError}
          </p>
        ) : doctorMode !== 'auto' && !targetDoctorUuid ? (
          <EmptyState title={t('change.chooseDoctor')} description={t('change.pickDoctorAbove')} />
        ) : slots === null ? (
          <LoadingState label={t('book.findingTimes')} />
        ) : daySlots.length === 0 ? (
          <EmptyState title={t('book.noSlotsDay')} description={t('book.noSlotsDayDesc')} />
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

function DoctorModeOption({
  label,
  active,
  disabled,
  onSelect,
}: {
  label: string;
  active: boolean;
  disabled?: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onSelect}
      className={cn(
        'rounded-md border p-2.5 text-center text-[12.5px] font-medium press-scale',
        disabled ? 'cursor-not-allowed opacity-40' : active ? 'border-[1.5px] border-primary bg-primary/5' : 'hover:bg-muted',
      )}
    >
      {label}
    </button>
  );
}
