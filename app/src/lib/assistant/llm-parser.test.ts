import { describe, expect, it } from 'vitest';
import { mergeParsed, validateLlmReply } from './llm-parser';
import type { Catalog, Parsed } from './parser';

const catalog: Catalog = {
  branches: [{ slug: 'hawally', nameEn: 'Hawally', nameAr: 'حولي' }],
  departments: [{ slug: 'gastroenterology', nameEn: 'Gastro', nameAr: 'هضمي' }],
  doctors: [{ id: 'd-omar', firstName: 'Omar', lastName: 'Haddad' }],
};
const today = '2026-12-20';

describe('LLM reply validation', () => {
  it('keeps valid fields', () => {
    const v = validateLlmReply({ intent: 'book', doctor: 'd-omar', branch: 'hawally', date_from: '2026-12-22', time_of_day: 'morning', time: '10:30' }, catalog, today);
    expect(v).toMatchObject({ intent: 'book', doctor: 'd-omar', branch: 'hawally', dateFrom: '2026-12-22', dateTo: '2026-12-22', timeOfDay: 'morning', time: '10:30' });
  });
  it('drops invented doctors, past dates and bad times', () => {
    const v = validateLlmReply({ doctor: 'dr-who', department: 'cardiology', date_from: '2026-12-01', time: '25:00', time_of_day: 'dawn' }, catalog, today);
    expect(v).toEqual({ source: 'llm' });
  });
  it('rejects non-JSON-shaped input', () => {
    expect(validateLlmReply('hello', catalog, today)).toBeNull();
    expect(validateLlmReply(null, catalog, today)).toBeNull();
  });
});

describe('merge', () => {
  const rules: Parsed = { language: 'ar', intent: 'unknown', yes: false, no: false, branch: 'hawally', source: 'rules' };
  it('lets rules win and fills gaps from the model', () => {
    const m = mergeParsed(rules, { intent: 'book', branch: 'jahra', doctor: 'd-omar', dateFrom: '2026-12-22' });
    expect(m).toMatchObject({ intent: 'book', branch: 'hawally', doctor: 'd-omar', dateFrom: '2026-12-22', source: 'llm' });
  });
  it('returns the rules untouched when the model is unavailable', () => {
    expect(mergeParsed(rules, null)).toBe(rules);
  });
});
