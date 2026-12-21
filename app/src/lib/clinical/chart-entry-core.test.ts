import { describe, expect, it } from 'vitest';
import { addInput, allergyStatus, changeInput, vitalsInput } from './chart-entry-core';

describe('allergyStatus', () => {
  it('never reads an empty list as "no allergies" unless a clinician confirmed it', () => {
    expect(allergyStatus({ allergies: [{}] })).toBe('listed');
    expect(allergyStatus({ allergies: [], allergiesConfirmedNone: true })).toBe('confirmed_none');
    expect(allergyStatus({ allergies: [] })).toBe('unknown');
  });
});

describe('chart entry input', () => {
  it('accepts a tidy allergy and drops empty optional text', () => {
    const r = addInput.parse({ kind: 'allergy', substance: '  Penicillin ', reaction: '', severity: 'severe' });
    expect(r).toMatchObject({ substance: 'Penicillin', reaction: undefined, severity: 'severe' });
  });

  it('refuses a blank name and an unknown severity', () => {
    expect(addInput.safeParse({ kind: 'allergy', substance: '  ' }).success).toBe(false);
    expect(addInput.safeParse({ kind: 'allergy', substance: 'Nuts', severity: 'catastrophic' }).success).toBe(false);
  });

  it('checks dates', () => {
    expect(addInput.safeParse({ kind: 'problem', label: 'Asthma', onsetDate: '2020-02-30' }).success).toBe(false);
    expect(addInput.safeParse({ kind: 'problem', label: 'Asthma', onsetDate: '2020-02-10' }).success).toBe(true);
    expect(addInput.safeParse({ kind: 'medication', name: 'Metformin', startDate: '' }).success).toBe(true);
  });

  it('keeps vitals plausible', () => {
    expect(vitalsInput.safeParse({ kind: 'vitals' }).success).toBe(false);
    expect(vitalsInput.safeParse({ kind: 'vitals', systolic: 120 }).success).toBe(false);
    expect(vitalsInput.safeParse({ kind: 'vitals', systolic: 80, diastolic: 120 }).success).toBe(false);
    expect(vitalsInput.safeParse({ kind: 'vitals', pulse: 400 }).success).toBe(false);
    expect(vitalsInput.safeParse({ kind: 'vitals', systolic: 120, diastolic: 80, pulse: 72, weightKg: 84.5 }).success).toBe(true);
  });

  it('only allows the changes that make sense for each kind of item', () => {
    expect(changeInput.safeParse({ kind: 'allergy', itemId: 'a', action: 'remove' }).success).toBe(true);
    expect(changeInput.safeParse({ kind: 'problem', itemId: 'a', action: 'resolve' }).success).toBe(true);
    expect(changeInput.safeParse({ kind: 'medication', itemId: 'a', action: 'delete' }).success).toBe(false);
  });
});
