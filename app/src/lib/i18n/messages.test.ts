import { describe, expect, it } from 'vitest';
import { allMessages, messageParts } from './messages';
import { translate, pick } from './translate';

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');

describe('message catalogue', () => {
  it('has no duplicate keys across areas', () => {
    const seen = new Set<string>();
    for (const part of messageParts) {
      for (const key of Object.keys(part)) {
        expect(seen.has(key), `duplicate key ${key}`).toBe(false);
        seen.add(key);
      }
    }
  });

  it('has an Arabic text for every message, with the same placeholders as the English (plural forms may spell numbers out)', () => {
    for (const [key, m] of Object.entries(allMessages)) {
      expect(m.en.trim(), `${key} English`).not.toBe('');
      expect(m.ar.trim(), `${key} Arabic`).not.toBe('');
      // Arabic may spell a number out ("خدمتان") instead of using {n}, but must not invent placeholders.
      const en = new Set(placeholders(m.en).split(',').filter(Boolean));
      for (const ph of placeholders(m.ar).split(',').filter(Boolean)) expect(en.has(ph), `${key}: {${ph}} not in English`).toBe(true);
      if (!/\.(one|two|few|other)$/.test(key)) expect(placeholders(m.ar), `${key} placeholders`).toBe(placeholders(m.en));
    }
  });

  it('patient-facing text never names internal systems', () => {
    // Patients once saw the name of an internal system and an internal ID (a long internal code).
    const leaks = Object.entries(allMessages)
      .filter(([, m]) => /openemr|\bemr\b|\bfhir\b|auto-?assign|patient-selectable/i.test(`${m.en} ${m.ar}`))
      .map(([k]) => k);
    expect(leaks).toEqual([]);
  });

  it('Arabic text is actually Arabic (not an untranslated copy)', () => {
    const untranslated = Object.entries(allMessages)
      .filter(([, m]) => !/[\u0600-\u06FF]/.test(m.ar) && /[A-Za-z]{4,}/.test(m.en))
      .map(([k]) => k);
    expect(untranslated).toEqual([]);
  });
});

describe('translate', () => {
  it('fills placeholders and falls back to the key for unknown messages', () => {
    expect(translate('en', 'doctor.bookWith', { name: 'Dr. Omar' })).toBe('Book an appointment with Dr. Omar');
    expect(translate('ar', 'doctor.bookWith', { name: 'د. عمر' })).toContain('د. عمر');
    // @ts-expect-error — an unknown key is a compile error; at runtime it degrades to the key
    expect(translate('ar', 'no.such.key')).toBe('no.such.key');
  });
  it('picks localized data fields', () => {
    expect(pick('ar', 'Hawally', 'حولي')).toBe('حولي');
    expect(pick('ar', 'Hawally', null)).toBe('Hawally');
    expect(pick('en', 'Hawally', 'حولي')).toBe('Hawally');
  });
});
