import { CLINIC_TIME_ZONE, addDays, clinicDayKey, clinicTodayKey } from '@/lib/clinic-time';
import { intlLocale, type Locale } from '@/lib/i18n';
import { translate } from '@/lib/i18n/translate';
/**
 * Display helpers for specialist identity and availability.
 *
 * Everything here is derived from authoritative provider data. Ratings, spoken
 * languages, procedure counts and visit modes appear in the visual design but
 * have no source in OpenEMR's user record, so they are deliberately absent —
 * synthesising credibility signals for a medical directory isn't acceptable,
 * even as placeholder content. Add them back only alongside a real data source.
 */

/** Next-available slot: raw ISO (drives tone logic) + a formatted label. */
export type NextAvailable = { iso: string; label: string };

/**
 * Normalize OpenEMR's free-form `physician_type` value into a user-facing role
 * label. The seed uses "doctor"; production data may have "nurse", "technician",
 * "other_licensed", etc. Returns null when there's no signal (don't render).
 */
export function formatSpecialistRole(physicianType?: string | null, locale: Locale = 'en'): string | null {
  if (!physicianType) return null;
  const t = physicianType.trim().toLowerCase();
  if (!t) return null;
  if (t === 'doctor' || t === 'physician' || t === 'md') return translate(locale, 'role.doctor');
  if (t === 'nurse' || t.startsWith('rn') || t === 'lpn') return translate(locale, 'role.nurse');
  if (t.includes('tech')) return translate(locale, 'role.technician');
  return translate(locale, 'role.other');
}

/**
 * Specialty names come from OpenEMR in English. The clinic's own specialties
 * have approved Arabic names (matching the department names); anything else is
 * shown as stored.
 */
const SPECIALTY_AR: Record<string, string> = {
  'obesity & bariatric surgery': 'السمنة وجراحة السمنة',
  'gastroenterology, endoscopy & liver': 'الجهاز الهضمي والمناظير والكبد',
  'clinical nutrition': 'التغذية العلاجية',
  'plastic & reconstructive surgery': 'جراحة التجميل والترميم',
  'general & specialist surgery': 'الجراحة العامة والتخصصية',
  'internal medicine': 'الطب الباطني',
  cardiology: 'أمراض القلب',
  pediatrics: 'طب الأطفال',
  dermatology: 'الأمراض الجلدية',
  orthopedics: 'جراحة العظام',
  ent: 'الأنف والأذن والحنجرة',
  'general practice': 'الطب العام',
  'family medicine': 'طب الأسرة',
};

export function specialtyLabel(specialty: string, locale: Locale = 'en'): string {
  return locale === 'ar' ? SPECIALTY_AR[specialty.trim().toLowerCase()] ?? specialty : specialty;
}

const SPECIALTY_KEY_BY_AR: Record<string, string> = Object.fromEntries(
  Object.entries(SPECIALTY_AR).map(([key, ar]) => [ar, key]),
);

/**
 * The language-independent key for a specialty, from either its stored
 * (English) text or its Arabic label. Most screens hand the avatar the label
 * they display, so without this a doctor's colour changed with the language.
 */
export function specialtyKey(labelOrKey: string): string {
  return SPECIALTY_KEY_BY_AR[labelOrKey.trim()] ?? labelOrKey;
}

/** Doctors' names are stored in Latin letters; the title is localised ("Dr." → "د."). */
export function doctorFullName(d: { title?: string; firstName: string; lastName: string }, locale: Locale = 'en'): string {
  const title = !d.title || d.title === 'Dr.' ? translate(locale, 'common.doctorTitle') : d.title;
  return `${title} ${d.firstName} ${d.lastName}`.trim();
}

/**
 * Availability signal for the avatar status dot, computed from the real next-
 * available slot's ISO start (not the formatted label — labels are display
 * text and shouldn't drive logic): green when the slot is today, amber when
 * later, slate when there's no upcoming slot.
 */
export function availabilityTone(nextAvailable?: NextAvailable): 'today' | 'soon' | 'none' {
  if (!nextAvailable) return 'none';
  return clinicDayKey(nextAvailable.iso) === clinicTodayKey() ? 'today' : 'soon';
}

/** Human label for a slot's ISO start: "Today at 9:00 AM" / "Tomorrow at …" / "Mon, Jul 14 · …". */
export function formatNextAvailable(iso: string, locale: Locale = 'en'): string {
  const d = new Date(iso);
  const day = clinicDayKey(iso);
  const today = clinicTodayKey();
  const tag = intlLocale(locale);
  const time = d.toLocaleTimeString(tag, { timeZone: CLINIC_TIME_ZONE, hour: 'numeric', minute: '2-digit' });
  if (day === today) return translate(locale, 'date.todayAt', { time });
  if (day === addDays(today, 1)) return translate(locale, 'date.tomorrowAt', { time });
  return `${d.toLocaleDateString(tag, { timeZone: CLINIC_TIME_ZONE, weekday: 'short', month: 'short', day: 'numeric' })} · ${time}`;
}
