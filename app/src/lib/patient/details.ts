import { z } from 'zod';
import { normalizeMobile } from '@/lib/auth/mobile';

const blankOr = <T extends z.ZodTypeAny>(schema: T) => z.union([z.literal(''), schema]);
const text = (max: number) => z.string().trim().max(max);

function isRealDay(v: string): boolean {
  const d = new Date(`${v}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/**
 * What staff may change on a registered patient. Every field is optional (only
 * the ones sent are changed); an empty string clears an optional detail.
 */
export const patientDetailsSchema = z
  .object({
    firstName: text(60).min(1),
    lastName: text(60).min(1),
    mobile: blankOr(text(30)),
    email: blankOr(z.string().trim().email().max(120)),
    dateOfBirth: blankOr(
      z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .refine(isRealDay, 'Not a real date')
        .refine((v) => v >= '1900-01-01' && v <= new Date().toISOString().slice(0, 10), 'Date of birth is out of range'),
    ),
    sex: z.enum(['male', 'female', 'other', 'unknown']),
    address: text(300),
    nationality: text(60),
    emergencyContactName: text(100),
    emergencyContactPhone: text(30),
    insuranceNote: text(300),
  })
  .partial()
  .transform((v) => ({ ...v, ...(v.mobile !== undefined ? { mobile: v.mobile === '' ? '' : normalizeMobile(v.mobile) } : {}) }));

export type PatientDetailsInput = z.output<typeof patientDetailsSchema>;
