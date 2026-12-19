import { describe, expect, it } from 'vitest';
import { civilIdCheckDigit, maskCivilId, normalizeCivilId, validateCivilId } from './civil-id';

/** Build a structurally valid ID with the right check digit. */
function make(prefix11: string): string {
  return prefix11 + civilIdCheckDigit(prefix11);
}
// Serials chosen so the computed check digit is a single digit (a remainder of 0 or 1 gives 11/10, which is never issued).
const GOOD = ['29001011234', '29505051111', '30001012222', '28712312345'].map((p) => {
  for (let serial = 0; serial < 10000; serial++) {
    const base = p.slice(0, 7) + String(serial).padStart(4, '0');
    if (civilIdCheckDigit(base) <= 9) return make(base);
  }
  throw new Error('no serial');
});

describe('Civil ID validation', () => {
  it('accepts IDs with a correct check digit and reads the birth date', () => {
    for (const id of GOOD) expect(validateCivilId(id).ok).toBe(true);
    const r = validateCivilId(GOOD[0]);
    expect(r.ok && r.birthDate).toBe('1990-01-01');
    const r2 = validateCivilId(GOOD[2]);
    expect(r2.ok && r2.birthDate).toBe('2000-01-01');
  });

  it('accepts spaces, dashes and Arabic-Indic digits', () => {
    const id = GOOD[0];
    const arabic = id.replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);
    expect(normalizeCivilId(`${id.slice(0, 4)} ${id.slice(4, 8)}-${id.slice(8)}`)).toBe(id);
    expect(validateCivilId(arabic).ok).toBe(true);
  });

  it('rejects a wrong check digit, wrong length, bad century, impossible or future birth date', () => {
    const id = GOOD[0];
    const wrong = id.slice(0, 11) + String((Number(id[11]) + 1) % 10);
    expect(validateCivilId(wrong)).toEqual({ ok: false, problem: 'checksum' });
    expect(validateCivilId(id.slice(0, 11))).toEqual({ ok: false, problem: 'length' });
    expect(validateCivilId('')).toEqual({ ok: false, problem: 'empty' });
    expect(validateCivilId(make('19001011234'.slice(0, 11)))).toMatchObject({ ok: false, problem: 'century' });
    expect(validateCivilId('290133311111')).toMatchObject({ ok: false, problem: 'birth_date' });
    expect(validateCivilId('399010111111', new Date('2026-01-01'))).toMatchObject({ ok: false, problem: 'birth_date' });
  });

  it('a single-digit typo is always caught', () => {
    const id = GOOD[1];
    let caught = 0;
    for (let i = 0; i < 12; i++) {
      for (const d of '0123456789') {
        if (d === id[i]) continue;
        const typo = id.slice(0, i) + d + id.slice(i + 1);
        if (!validateCivilId(typo).ok) caught++;
      }
    }
    expect(caught).toBe(12 * 9);
  });

  it('masks all but the last four digits', () => {
    expect(maskCivilId('1234')).toBe('••••••••1234');
    expect(maskCivilId(null)).toBe('—');
  });
});
