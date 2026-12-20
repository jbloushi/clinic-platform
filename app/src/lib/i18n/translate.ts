import type { Locale } from '../i18n';
import { allMessages, type MessageKey } from './messages';

export type { MessageKey } from './messages';
export type TParams = Record<string, string | number>;
export type TFunction = (key: MessageKey, params?: TParams) => string;

/** Numbers read in Arabic-Indic digits in Arabic text, matching prices and times elsewhere on the site. */
function formatParam(locale: Locale, value: string | number): string {
  if (typeof value === 'number' && locale === 'ar') return new Intl.NumberFormat('ar-KW', { useGrouping: false }).format(value);
  return String(value);
}

/** Look a message up in the given locale, filling `{placeholders}`. Pure and client-safe. */
export function translate(locale: Locale, key: MessageKey, params?: TParams): string {
  const entry = allMessages[key];
  const text = (entry ? entry[locale] : undefined) ?? entry?.en ?? key;
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (match, name: string) => (name in params ? formatParam(locale, params[name]) : match));
}

export function makeT(locale: Locale): TFunction {
  return (key, params) => translate(locale, key, params);
}

/** Pick by locale for data that carries its own translations (department nameEn/nameAr…). */
export function pick<T>(locale: Locale, en: T, ar: T | null | undefined): T {
  return locale === 'ar' && ar ? ar : en;
}

/**
 * Pick the plural form of a message family (`base.one` / `.two` / `.few` /
 * `.other`). English has one/other; Arabic also has a dual (2) and a "few"
 * form for 3–10.
 */
export function plural(locale: Locale, base: string, n: number, params?: TParams): string {
  const form =
    locale === 'ar' ? (n === 1 ? 'one' : n === 2 ? 'two' : n >= 3 && n <= 10 ? 'few' : 'other') : n === 1 ? 'one' : 'other';
  return translate(locale, `${base}.${form}` as MessageKey, { n, ...params });
}
