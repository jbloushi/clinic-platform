import { describe, expect, it } from 'vitest';
import { formatMobile, isValidMobile, normalizeMobile } from './mobile';

describe('normalizeMobile (Kuwait default)', () => {
  it.each([
    ['50001234', '+96550001234'],
    ['5000 1234', '+96550001234'],
    ['+965 5000 1234', '+96550001234'],
    ['0096550001234', '+96550001234'],
    ['٥٠٠٠١٢٣٤', '+96550001234'],
    ['+44 7700 900123', '+447700900123'],
  ])('%s → %s', (input, expected) => {
    expect(normalizeMobile(input)).toBe(expected);
  });

  it('accepts Kuwaiti mobiles and rejects landlines and junk', () => {
    expect(isValidMobile('+96550001234')).toBe(true);
    expect(isValidMobile('+96541001234')).toBe(true);
    expect(isValidMobile('+96522001234')).toBe(false); // landline
    expect(isValidMobile('+9655000123')).toBe(false); // 7 digits
    expect(isValidMobile('+447700900123')).toBe(true);
  });

  it('formats for display', () => {
    expect(formatMobile('+96550001234')).toBe('+965 5000 1234');
  });
});
