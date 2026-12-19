/**
 * Phone numbers are stored in E.164 (`+96550001234`) so the same patient typed
 * as "50001234", "0096550001234", "+965 5000 1234" or with Arabic-Indic digits
 * ("٥٠٠٠١٢٣٤") resolves to one identity, and so WhatsApp — which needs the
 * country code — can reach them.
 *
 * Kuwait is the default country: a bare 8-digit number is a Kuwaiti one.
 */

export const DEFAULT_COUNTRY_CODE = process.env.NEXT_PUBLIC_DEFAULT_COUNTRY_CODE || '965';

const ARABIC_INDIC = '٠١٢٣٤٥٦٧٨٩';
const PERSIAN = '۰۱۲۳۴۵۶۷۸۹';

/** Arabic-Indic and Persian digits → ASCII. Leaves everything else alone. */
export function toAsciiDigits(value: string): string {
  return value.replace(/[٠-٩۰-۹]/g, (ch) => {
    const i = ARABIC_INDIC.indexOf(ch);
    return String(i >= 0 ? i : PERSIAN.indexOf(ch));
  });
}

export function normalizeMobile(raw: string): string {
  const ascii = toAsciiDigits(raw).trim();
  const hasPlus = ascii.startsWith('+');
  let digits = ascii.replace(/\D/g, '');
  if (!hasPlus && digits.startsWith('00')) digits = digits.slice(2);
  else if (!hasPlus && digits.length === 8) digits = DEFAULT_COUNTRY_CODE + digits;
  return digits ? `+${digits}` : '';
}

/**
 * Kuwaiti mobiles are 8 digits starting 4, 5, 6 or 9 (landlines start 2).
 * Other countries get a plain E.164 length check — a visitor's foreign number
 * is still a valid way to reach them.
 */
export function isValidMobile(normalized: string): boolean {
  if (!/^\+\d{8,15}$/.test(normalized)) return false;
  if (normalized.startsWith('+965')) return /^\+965[4569]\d{7}$/.test(normalized);
  return true;
}

/** "+96550001234" → "+965 5000 1234" for display. */
export function formatMobile(normalized: string): string {
  const m = /^\+965(\d{4})(\d{4})$/.exec(normalized);
  return m ? `+965 ${m[1]} ${m[2]}` : normalized;
}
