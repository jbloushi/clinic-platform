import { cookies, headers } from 'next/headers';
import { DEFAULT_LOCALE, isLocale, LOCALE_COOKIE, type Locale } from './i18n';

/**
 * Server-only half of the locale plumbing.
 *
 * Kept separate from `./i18n` because `next/headers` can't be pulled into a
 * client component's module graph — the language switcher imports the labels and
 * helpers from there, and would fail to compile if this lived alongside them.
 *
 * Staff areas are always English. Otherwise: the visitor's explicit choice (cookie), then their browser language —
 * a phone set to Arabic opens the site in Arabic on the first visit — then English.
 */
/** Staff portals are English-only for now; only the patient site is bilingual. */
const STAFF_AREAS = ['/ops', '/doctor', '/staff'];

export async function getLocale(): Promise<Locale> {
  const path = (await headers()).get('x-clinic-path') ?? '';
  if (STAFF_AREAS.some((area) => path === area || path.startsWith(`${area}/`))) return 'en';
  const value = (await cookies()).get(LOCALE_COOKIE)?.value;
  if (isLocale(value)) return value;
  const accept = (await headers()).get('accept-language') ?? '';
  const first = accept.split(',')[0]?.trim().toLowerCase().slice(0, 2);
  return isLocale(first) ? first : DEFAULT_LOCALE;
}
