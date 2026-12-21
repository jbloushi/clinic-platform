import { describe, expect, it } from 'vitest';
import { patientDetailsSchema } from './details';

describe('patientDetailsSchema', () => {
  it('changes only what is sent, tidies it and puts the mobile in international form', () => {
    const r = patientDetailsSchema.parse({ firstName: '  Sara ', mobile: '5000 1234' });
    expect(r).toEqual({ firstName: 'Sara', mobile: '+96550001234' });
  });

  it('lets blank clear an optional detail', () => {
    const r = patientDetailsSchema.parse({ email: '', address: '', emergencyContactPhone: '' });
    expect(r).toMatchObject({ email: '', address: '', emergencyContactPhone: '' });
  });

  it('refuses a blank name, a bad email and impossible dates', () => {
    expect(patientDetailsSchema.safeParse({ firstName: '  ' }).success).toBe(false);
    expect(patientDetailsSchema.safeParse({ email: 'not-an-email' }).success).toBe(false);
    expect(patientDetailsSchema.safeParse({ dateOfBirth: '1990-02-30' }).success).toBe(false);
    expect(patientDetailsSchema.safeParse({ dateOfBirth: '2999-01-01' }).success).toBe(false);
    expect(patientDetailsSchema.safeParse({ dateOfBirth: '1990-02-10' }).success).toBe(true);
    expect(patientDetailsSchema.safeParse({ sex: 'robot' }).success).toBe(false);
  });
});
