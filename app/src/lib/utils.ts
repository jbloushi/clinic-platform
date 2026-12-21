import { CLINIC_TIME_ZONE, clinicDayKey, daysBetween } from '@/lib/clinic-time';
import { intlLocale, type Locale } from '@/lib/i18n';
import { translate } from '@/lib/i18n/translate';
import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Minor units per major unit. KWD (and BHD, OMR, JOD) have three decimals —
 * 1 KD = 1000 fils — so every stored `*Minor` amount in KWD is in fils.
 */
const MINOR_UNITS: Record<string, number> = { KWD: 1000, BHD: 1000, OMR: 1000, JOD: 1000 };

export function minorPerMajor(currency = 'KWD'): number {
  return MINOR_UNITS[currency] ?? 100;
}

/** Major-unit amount typed by staff ("25" or "12.5") → stored minor units. */
export function toMinor(major: number | string, currency = 'KWD'): number {
  return Math.round(Number(major) * minorPerMajor(currency));
}

/** Stored minor units → major-unit number. */
export function toMajor(amountMinor: number, currency = 'KWD'): number {
  return amountMinor / minorPerMajor(currency);
}

export function formatCurrency(amountMinor: number, currency = 'KWD'): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(toMajor(amountMinor, currency));
}

/**
 * Patient-facing price. The design shows prices as "KD 30" rather than the
 * accounting form ("KWD 30.000"), and trims trailing zeros so a round fee reads
 * as a round number. Uses the same minor-unit convention as `formatCurrency`
 * so both render the same stored value.
 *
 * Staff/billing screens should keep `formatCurrency` — the explicit ISO code
 * matters there.
 */
const PRICE_SYMBOL: Record<string, string> = { KWD: 'KD' };
const PRICE_SYMBOL_AR: Record<string, string> = { KWD: 'د.ك' };

/** A plain integer in the reader's digits (Arabic-Indic for Arabic). */
export function formatNumber(value: number, locale: Locale = 'en'): string {
  return new Intl.NumberFormat(locale === 'ar' ? 'ar-KW' : 'en-US', { useGrouping: false }).format(value);
}

export function formatPrice(amountMinor: number, currency = 'KWD', locale: Locale = 'en'): string {
  const major = toMajor(amountMinor, currency);
  const fraction = Math.round(Math.log10(minorPerMajor(currency)));
  const decimals = Number.isInteger(major) ? 0 : fraction;
  const amount = new Intl.NumberFormat(intlLocale(locale), {
    minimumFractionDigits: decimals,
    maximumFractionDigits: fraction,
  }).format(major);
  return locale === 'ar' ? `${amount} ${PRICE_SYMBOL_AR[currency] ?? currency}` : `${PRICE_SYMBOL[currency] ?? currency} ${amount}`;
}

/**
 * Masks an identifier for display, keeping only the leading characters:
 * "290010112345" → "29··········". Used for Civil ID and any other sensitive
 * value that appears in a summary — clinicians confirm the prefix without the
 * full number being on screen or in a screenshot.
 */
export function maskIdentifier(value: string | null | undefined, visible = 2): string {
  if (!value) return '—';
  const trimmed = value.trim();
  if (trimmed.length <= visible) return '·'.repeat(trimmed.length);
  return trimmed.slice(0, visible) + '·'.repeat(Math.min(10, trimmed.length - visible));
}

/** Whole years between a date of birth and today. */
export function ageFrom(dateOfBirth: string | null | undefined, now = new Date()): number | null {
  if (!dateOfBirth) return null;
  const dob = new Date(dateOfBirth);
  if (Number.isNaN(dob.getTime())) return null;
  let age = now.getFullYear() - dob.getFullYear();
  const monthDelta = now.getMonth() - dob.getMonth();
  if (monthDelta < 0 || (monthDelta === 0 && now.getDate() < dob.getDate())) age -= 1;
  return age >= 0 && age < 140 ? age : null;
}

/** Relative day label for appointment cards: "Today", "In 2 days", "3 days ago". */
export function formatRelativeDay(iso: string, now = new Date(), locale: Locale = 'en'): string {
  const days = daysBetween(clinicDayKey(now), clinicDayKey(iso));
  if (days === 0) return translate(locale, 'date.today');
  if (days === 1) return translate(locale, 'date.tomorrow');
  if (days === -1) return translate(locale, 'date.yesterday');
  const n = Math.abs(days);
  const key = n === 2 ? 'Two' : n > 10 ? 'Many' : '';
  if (days > 1) return translate(locale, key === 'Two' ? 'date.inTwoDays' : key === 'Many' ? 'date.inManyDays' : 'date.inDays', { n: days });
  return translate(locale, key === 'Two' ? 'date.twoDaysAgo' : key === 'Many' ? 'date.manyDaysAgo' : 'date.daysAgo', { n });
}

export function formatDate(iso: string, locale: Locale = 'en'): string {
  return new Date(iso).toLocaleDateString(intlLocale(locale), { timeZone: CLINIC_TIME_ZONE, year: 'numeric', month: 'short', day: 'numeric' });
}

export function formatTime(iso: string, locale: Locale = 'en'): string {
  return new Date(iso).toLocaleTimeString(intlLocale(locale), { timeZone: CLINIC_TIME_ZONE, hour: 'numeric', minute: '2-digit' });
}

export function formatDateTime(iso: string, locale: Locale = 'en'): string {
  return `${formatDate(iso, locale)} · ${formatTime(iso, locale)}`;
}
