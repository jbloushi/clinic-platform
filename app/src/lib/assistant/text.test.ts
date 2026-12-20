import { describe, expect, it } from 'vitest';
import { detectLanguage } from './text';

describe('detectLanguage', () => {
  it.each([
    ['أبي موعد باجر', 'ar'],
    ['abi maw3ed bukra', 'ar'],
    ['abi appointment bukra', 'ar'],
    ['shlonik', 'ar'],
    ['7ajz 3ind doctor omar', 'ar'],
    ['I want an appointment tomorrow', 'en'],
    ['at 10am tomorrow please', 'en'],
    ['the 2nd one', 'en'],
    ['Dr Mariam Al Sabah', 'en'],
    ['hi', 'en'],
  ])('%s → %s', (text, lang) => {
    expect(detectLanguage(text, 'en')).toBe(lang);
  });

  it('keeps the fallback for digits only', () => {
    expect(detectLanguage('2', 'en')).toBe('en');
    expect(detectLanguage('٢', 'ar')).toBe('ar');
  });
});
