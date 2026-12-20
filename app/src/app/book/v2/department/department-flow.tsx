'use client';
import { useLocale, useT } from '@/lib/i18n/client';
import { formatPrice } from '@/lib/utils';
import { plural } from '@/lib/i18n/translate';
import type { MessageKey } from '@/lib/i18n/translate';
import { addDays, clinicTodayKey } from '@/lib/clinic-time';

import { useState } from 'react';
import { ChevronLeft, ChevronRight, Check, Layers } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { EmptyState } from '@/components/domain/states';
import { cn, formatCurrency } from '@/lib/utils';
import { DoctorRecommendationStep } from '../service/doctor-recommendation';
import { SlotPicker, type ServiceOpt } from '../service/service-flow';

export type DepartmentOpt = {
  id: string;
  slug: string;
  name: string;
  services: ServiceOpt[];
};

type DateRange = { from: string; to: string };

/**
 * Department-path booking: pick a department, then a service, then a date
 * range, then a doctor who has an opening in it. Mirrors the service path's
 * shape (same components downstream — DoctorRecommendationStep, SlotPicker),
 * just gated by department and with a range step in between service and the
 * doctor list.
 */
export function DepartmentFlow({
  branchSlug,
  branchId,
  departments,
  initialDepartmentId,
  initialServiceId,
}: {
  branchSlug: string;
  branchId: string;
  departments: DepartmentOpt[];
  /** Deep-link preselection — arriving from a department or service page. */
  initialDepartmentId?: string;
  initialServiceId?: string;
}) {
  const [department, setDepartment] = useState<DepartmentOpt | null>(
    () => departments.find((d) => d.id === initialDepartmentId) ?? null,
  );
  const [service, setService] = useState<ServiceOpt | null>(
    () => department?.services.find((s) => s.id === initialServiceId) ?? null,
  );
  const [range, setRange] = useState<DateRange | null>(null);
  const [blind, setBlind] = useState(false);

  if (!department) {
    return <DepartmentPicker departments={departments} onSelect={setDepartment} />;
  }
  if (!service) {
    return (
      <ServicePicker
        department={department}
        onSelect={setService}
        onBack={() => setDepartment(null)}
      />
    );
  }
  if (!range) {
    return (
      <RangePicker
        service={service}
        onSelect={setRange}
        onBack={() => setService(null)}
      />
    );
  }
  if (blind) {
    return (
      <SlotPicker
        service={service}
        branchSlug={branchSlug}
        branchId={branchId}
        onChangeService={() => {
          setService(null);
          setRange(null);
          setBlind(false);
        }}
      />
    );
  }
  return (
    <DoctorRecommendationStep
      service={service}
      branchSlug={branchSlug}
      branchId={branchId}
      range={range}
      onBackToBlind={() => setBlind(true)}
      onChangeService={() => {
        setService(null);
        setRange(null);
      }}
    />
  );
}

function DepartmentPicker({
  departments,
  onSelect,
}: {
  departments: DepartmentOpt[];
  onSelect: (d: DepartmentOpt) => void;
}) {
  const t = useT();
  const locale = useLocale();
  if (departments.length === 0) {
    return (
      <Card>
        <CardContent className="p-0">
          <EmptyState title={t('book.noDepartments')} description={t('book.noDepartmentsDesc')} />
        </CardContent>
      </Card>
    );
  }
  return (
    <div className="grid gap-2.5 sm:grid-cols-2">
      {departments.map((d) => (
        <button
          key={d.id}
          type="button"
          onClick={() => onSelect(d)}
          className="press-scale flex min-h-[64px] items-center gap-3.5 rounded-card border bg-surface p-4 text-start hover:border-primary/40"
        >
          <span
            aria-hidden
            className="inline-flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-[11px] bg-tint-teal text-primary"
          >
            <Layers className="h-[18px] w-[18px]" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[14px] font-semibold">{d.name}</span>
            <span className="block truncate text-[12px] text-muted-foreground">
              {plural(locale, 'book.servicesCount', d.services.length)}
            </span>
          </span>
          <ChevronRight className="h-4 w-4 shrink-0 text-primary rtl:rotate-180" aria-hidden />
        </button>
      ))}
    </div>
  );
}

function ServicePicker({
  department,
  onSelect,
  onBack,
}: {
  department: DepartmentOpt;
  onSelect: (s: ServiceOpt) => void;
  onBack: () => void;
}) {
  const t = useT();
  const locale = useLocale();
  return (
    <div className="space-y-4">
      <button
        type="button"
        onClick={onBack}
        className="flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
      >
        <ChevronLeft className="h-4 w-4 rtl:rotate-180" /> {t('book.changeDepartment')}
      </button>
      <p className="text-[12px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">{department.name}</p>
      <div className="grid gap-2 sm:grid-cols-2">
        {department.services.map((s) => (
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
    </div>
  );
}

const RANGE_PRESETS: { key: string; label: MessageKey; days: number; offsetDays?: number }[] = [
  { key: 'this-week', label: 'book.range.thisWeek', days: 7 },
  { key: 'next-week', label: 'book.range.nextWeek', days: 7, offsetDays: 7 },
  { key: 'this-month', label: 'book.range.next30', days: 30 },
];

function RangePicker({
  service,
  onSelect,
  onBack,
}: {
  service: ServiceOpt;
  onSelect: (r: DateRange) => void;
  onBack: () => void;
}) {
  const t = useT();
  const locale = useLocale();
  const [preset, setPreset] = useState<string | 'custom'>('this-week');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');

  function continueWithRange() {
    if (preset === 'custom') {
      if (!customFrom || !customTo || customFrom > customTo) return;
      onSelect({ from: customFrom, to: customTo });
      return;
    }
    const chosen = RANGE_PRESETS.find((p) => p.key === preset)!;
    const from = addDays(clinicTodayKey(), chosen.offsetDays ?? 0);
    onSelect({ from, to: addDays(from, chosen.days - 1) });
  }

  const customInvalid = preset === 'custom' && customFrom && customTo && customFrom > customTo;

  return (
    <div className="space-y-4">
      <button
        type="button"
        onClick={onBack}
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

      <fieldset>
        <legend className="text-[12px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
          {t('book.range.when')}
        </legend>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {RANGE_PRESETS.map((p) => {
            const active = preset === p.key;
            return (
              <button
                key={p.key}
                type="button"
                aria-pressed={active}
                onClick={() => setPreset(p.key)}
                className={cn(
                  'press-scale flex min-h-[48px] items-center justify-between rounded-lg border bg-card px-4 text-sm font-medium',
                  active ? 'border-primary bg-tint-teal text-primary' : 'hover:border-primary/40',
                )}
              >
                {t(p.label)}
                {active && <Check className="h-4 w-4" strokeWidth={3} />}
              </button>
            );
          })}
          <button
            type="button"
            aria-pressed={preset === 'custom'}
            onClick={() => setPreset('custom')}
            className={cn(
              'press-scale flex min-h-[48px] items-center justify-between rounded-lg border bg-card px-4 text-sm font-medium',
              preset === 'custom' ? 'border-primary bg-tint-teal text-primary' : 'hover:border-primary/40',
            )}
          >
            {t('book.range.custom')}
            {preset === 'custom' && <Check className="h-4 w-4" strokeWidth={3} />}
          </button>
        </div>

        {preset === 'custom' && (
          <div className="mt-3 grid grid-cols-2 gap-2.5">
            <label className="text-xs font-medium text-muted-foreground">
              {t('book.range.from')}
              <input
                type="date"
                value={customFrom}
                min={clinicTodayKey()}
                onChange={(e) => setCustomFrom(e.target.value)}
                className="mt-1 block w-full rounded-md border bg-card px-3 py-2 text-sm"
              />
            </label>
            <label className="text-xs font-medium text-muted-foreground">
              {t('book.range.to')}
              <input
                type="date"
                value={customTo}
                min={customFrom || clinicTodayKey()}
                onChange={(e) => setCustomTo(e.target.value)}
                className="mt-1 block w-full rounded-md border bg-card px-3 py-2 text-sm"
              />
            </label>
            {customInvalid && (
              <p className="col-span-2 text-xs text-[#8A2E24]">{t('book.range.invalid')}</p>
            )}
          </div>
        )}
      </fieldset>

      <button
        type="button"
        disabled={preset === 'custom' && (!customFrom || !customTo || !!customInvalid)}
        onClick={continueWithRange}
        className="press-scale flex min-h-[44px] w-full items-center justify-center rounded-control bg-primary text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {t('book.range.seeDoctors')}
      </button>
    </div>
  );
}
