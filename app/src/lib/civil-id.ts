import { toAsciiDigits } from '@/lib/auth/mobile';

/**
 * Kuwait Civil ID (PACI) — 12 digits: C YYMMDD SSSS K
 *   C       century of birth: 2 = 1900s, 3 = 2000s
 *   YYMMDD  date of birth
 *   SSSS    serial
 *   K       check digit = 11 − (Σ digit × weight mod 11), weights 2,1,6,3,7,9,10,5,8,4,2
 *
 * Pure and client-safe so the same rules run in the form and on the server.
 * The checksum catches nearly all typos; it does not prove the number belongs
 * to the person, which is why staff still look at the physical card.
 */

const WEIGHTS = [2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2] as const;

export type CivilIdProblem = 'empty' | 'length' | 'century' | 'birth_date' | 'checksum';

/** Strips spaces/dashes and converts Arabic-Indic digits. Does not validate. */
export function normalizeCivilId(raw: string): string {
  return toAsciiDigits(raw).replace(/[\s\-.]/g, '');
}

export function civilIdCheckDigit(first11: string): number {
  const sum = WEIGHTS.reduce((acc, w, i) => acc + Number(first11[i]) * w, 0);
  return 11 - (sum % 11);
}

export type CivilIdResult =
  | { ok: true; civilId: string; birthDate: string }
  | { ok: false; problem: CivilIdProblem };

export function validateCivilId(raw: string, now = new Date()): CivilIdResult {
  const id = normalizeCivilId(raw);
  if (!id) return { ok: false, problem: 'empty' };
  if (!/^\d{12}$/.test(id)) return { ok: false, problem: 'length' };
  if (id[0] !== '2' && id[0] !== '3') return { ok: false, problem: 'century' };

  const year = (id[0] === '2' ? 1900 : 2000) + Number(id.slice(1, 3));
  const month = Number(id.slice(3, 5));
  const day = Number(id.slice(5, 7));
  const birth = new Date(Date.UTC(year, month - 1, day));
  if (month < 1 || month > 12 || day < 1 || day > 31 || birth.getTime() > now.getTime()) {
    return { ok: false, problem: 'birth_date' };
  }

  if (civilIdCheckDigit(id.slice(0, 11)) !== Number(id[11])) return { ok: false, problem: 'checksum' };

  const pad = (n: number) => String(n).padStart(2, '0');
  return { ok: true, civilId: id, birthDate: `${year}-${pad(month)}-${pad(day)}` };
}

/** "••••••••1234" — enough for staff to match against the card, not enough to reuse. */
export function maskCivilId(last4: string | null | undefined): string {
  return last4 ? `••••••••${last4}` : '—';
}
