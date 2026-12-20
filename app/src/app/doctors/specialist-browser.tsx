'use client';
import { useLocale, useT } from '@/lib/i18n/client';
import { clinicDayKey, clinicTodayKey } from '@/lib/clinic-time';

import { useMemo, useState } from 'react';
import { Search, Stethoscope, X } from 'lucide-react';
import { DoctorCard } from '@/components/domain/doctor-card';
import { EmptyState } from '@/components/domain/states';
import { cn } from '@/lib/utils';
import { specialtyColor } from '@/lib/specialty-colors';
import { doctorFullName, specialtyLabel, type NextAvailable } from '@/lib/specialist-meta';
import { plural, type MessageKey } from '@/lib/i18n/translate';
import type { Practitioner } from '@/lib/data/types';

type AvailabilityFilter = 'any' | 'today' | 'week';

const AVAILABILITY_LABEL: Record<AvailabilityFilter, MessageKey> = {
  any: 'doctors.any',
  today: 'doctors.today',
  week: 'doctors.week',
};

/**
 * Client-side filtering for the specialist directory.
 *
 * The server hands over the full active roster plus each specialist's real
 * next-available slot, so typing and tapping filters in-memory — no round-trip,
 * no Search button. Filters are limited to things the platform actually knows:
 * name, specialty, and provider-computed availability.
 */
const key = (value: string) => value.trim().toLowerCase();

export function SpecialistBrowser({
  specialists,
  nextAvailable,
  branchSlug,
  initialSpecialties = [],
}: {
  specialists: Practitioner[];
  nextAvailable: Record<string, NextAvailable>;
  /** Branch already chosen in the booking funnel, carried into each card's links. */
  branchSlug?: string;
  /**
   * Specialty values to pre-filter by — a department maps to several, so this
   * is a set rather than one string. Matched case-insensitively, because these
   * come from a curated mapping while the practitioner's own value is free text
   * typed into OpenEMR.
   */
  initialSpecialties?: string[];
}) {
  const t = useT();
  const locale = useLocale();
  const [query, setQuery] = useState('');
  const [specialty, setSpecialty] = useState('');
  // Narrowing from the department view: a chip selection replaces it entirely,
  // so the patient is never filtered by two things they can only see one of.
  const [scoped, setScoped] = useState(() => new Set(initialSpecialties.map(key)));
  const [availability, setAvailability] = useState<AvailabilityFilter>('any');

  const specialties = useMemo(
    () => Array.from(new Set(specialists.map((s) => s.specialty).filter(Boolean))).sort(),
    [specialists],
  );

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    const today = clinicTodayKey();

    return specialists.filter((specialist) => {
      // Set membership, matched on a normalised key. A strict `!==` against one
      // string could never match a department, whose specialties are several
      // values entered by hand in OpenEMR.
      if (specialty) {
        if (key(specialist.specialty) !== key(specialty)) return false;
      } else if (scoped.size > 0 && !scoped.has(key(specialist.specialty))) {
        return false;
      }

      if (availability !== 'any') {
        const slot = nextAvailable[specialist.id];
        if (!slot) return false;
        if (availability === 'today' && clinicDayKey(slot.iso) !== today) return false;
      }

      if (!term) return true;
      // Match against both languages so an Arabic or English term finds the same doctor.
      return `${specialist.title} ${doctorFullName(specialist, 'ar')} ${specialist.firstName} ${specialist.lastName} ${specialist.specialty} ${specialtyLabel(specialist.specialty, 'ar')}`
        .toLowerCase()
        .includes(term);
    });
  }, [specialists, query, specialty, scoped, availability, nextAvailable]);

  const anyFilterOn =
    query.trim() !== '' || specialty !== '' || scoped.size > 0 || availability !== 'any';

  return (
    <div>
      {/* Sticks below the site header rather than at the viewport edge — the
          header is `sticky top-0` at a higher z-index, so top-0 here would
          slide the filters underneath it. */}
      <div className="sticky top-16 z-30 -mx-5 border-b bg-surface px-5 pb-3.5 pt-3 md:-mx-8 md:px-8">
        <div className="mx-auto max-w-4xl space-y-3">
          <div className="flex items-center gap-2.5 rounded-control border bg-background ps-3 pe-1.5">
            <Search className="h-[17px] w-[17px] shrink-0 text-placeholder" aria-hidden />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t('doctors.searchPlaceholder')}
              aria-label={t('doctors.searchAria')}
              className="h-[44px] min-w-0 flex-1 bg-transparent text-[14px] outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label={t('doctors.clearSearch')}
                className="flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            )}
          </div>

          <div className="rail" role="group" aria-label={t('doctors.filterSpecialty')}>
            <Chip
              label={t('doctors.all')}
              active={specialty === '' && scoped.size === 0}
              onClick={() => {
                setSpecialty('');
                setScoped(new Set());
              }}
            />
            {specialties.map((item) => {
              const color = specialtyColor(item);
              const active = specialty === item;
              return (
                <Chip
                  key={item}
                  label={specialtyLabel(item, locale)}
                  active={active}
                  dotClass={color.dot}
                  onClick={() => {
                    // Picking a chip replaces the department scope — two
                    // filters where only one is visible reads as a bug.
                    setScoped(new Set());
                    setSpecialty(active ? '' : item);
                  }}
                />
              );
            })}
          </div>

          <div className="rail" role="group" aria-label={t('doctors.filterAvailability')}>
            {(Object.keys(AVAILABILITY_LABEL) as AvailabilityFilter[]).map((value) => (
              <Chip
                key={value}
                label={t(AVAILABILITY_LABEL[value])}
                active={availability === value}
                onClick={() => setAvailability(value)}
              />
            ))}
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-4xl pt-4">
        <div className="mb-3 flex items-center justify-between gap-3 text-[12.5px]">
          <p className="text-muted-foreground" aria-live="polite">
            <span className="font-semibold text-foreground">{plural(locale, 'doctors.count', filtered.length)}</span>
            {specialty ? t('doctors.inSpecialty', { specialty: specialtyLabel(specialty, locale) }) : ''}
          </p>
          {anyFilterOn && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setSpecialty('');
                setScoped(new Set());
                setAvailability('any');
              }}
              className="font-semibold text-primary hover:underline"
            >
              {t('doctors.clearFilters')}
            </button>
          )}
        </div>

        {filtered.length === 0 ? (
          <div className="rounded-card border bg-surface">
            <EmptyState
              icon={<Stethoscope className="h-5 w-5" />}
              title={t('doctors.noMatch')}
              description={t('doctors.noMatchDesc')}
            />
          </div>
        ) : (
          <div className="grid gap-3 lg:grid-cols-2">
            {filtered.map((specialist) => (
              <DoctorCard
                key={specialist.id}
                specialist={specialist}
                nextAvailable={nextAvailable[specialist.id]}
                branchSlug={branchSlug}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function Chip({
  label,
  active,
  dotClass,
  onClick,
}: {
  label: string;
  active: boolean;
  dotClass?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'press-scale inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-[12.5px] font-semibold transition-colors',
        active
          ? 'border-primary bg-primary text-primary-foreground'
          : 'bg-surface text-foreground/75 hover:bg-muted',
      )}
    >
      {dotClass && !active && <span aria-hidden className={cn('h-1.5 w-1.5 rounded-full', dotClass)} />}
      {label}
    </button>
  );
}
