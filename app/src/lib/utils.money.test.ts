import { describe, expect, it } from 'vitest';
import { formatCurrency, formatPrice, toMajor, toMinor } from './utils';

describe('KWD money (3 decimals, fils)', () => {
  it('stores 25 KD as 25000 fils', () => {
    expect(toMinor('25')).toBe(25000);
    expect(toMinor('12.5')).toBe(12500);
    expect(toMajor(25000)).toBe(25);
  });
  it('formats patient-facing prices', () => {
    expect(formatPrice(25000)).toBe('KD 25');
    expect(formatPrice(12500)).toBe('KD 12.500');
  });
  it('formats staff currency with the ISO code and three decimals', () => {
    expect(formatCurrency(25000)).toMatch(/KWD\s?25\.000/);
  });
});
