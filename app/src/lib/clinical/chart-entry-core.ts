import { z } from 'zod';

/** What a chart can say about allergies: listed, confirmed none, or simply not asked yet. */
export type AllergyStatus = 'listed' | 'confirmed_none' | 'unknown';

export function allergyStatus(history: { allergies: unknown[]; allergiesConfirmedNone?: boolean }): AllergyStatus {
  if (history.allergies.length > 0) return 'listed';
  return history.allergiesConfirmedNone ? 'confirmed_none' : 'unknown';
}

/** True for a calendar day that exists. Round-trips, so 2020-02-30 (rolled into March by the parser) is refused. */
function isRealDay(v: string): boolean {
  const d = new Date(`${v}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : undefined));
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-12-22')
  // Round-trip so 2020-02-30 (which the parser quietly rolls into March) is refused.
  .refine((v) => isRealDay(v), 'Not a real date')
  .optional()
  .or(z.literal('').transform(() => undefined));

export const allergyInput = z.object({
  kind: z.literal('allergy'),
  substance: text(120),
  reaction: optionalText(200),
  severity: z.enum(['mild', 'moderate', 'severe']).optional(),
});

export const problemInput = z.object({
  kind: z.literal('problem'),
  label: text(200),
  code: optionalText(40),
  onsetDate: day,
});

export const medicationInput = z.object({
  kind: z.literal('medication'),
  name: text(160),
  dosage: optionalText(200),
  startDate: day,
});

export const vitalsInput = z
  .object({
    kind: z.literal('vitals'),
    systolic: z.number().int().min(50).max(300).optional(),
    diastolic: z.number().int().min(30).max(200).optional(),
    pulse: z.number().int().min(20).max(250).optional(),
    temperatureC: z.number().min(30).max(45).optional(),
    heightCm: z.number().min(30).max(250).optional(),
    weightKg: z.number().min(1).max(500).optional(),
  })
  .refine(
    (v) => [v.systolic, v.diastolic, v.pulse, v.temperatureC, v.heightCm, v.weightKg].some((n) => n !== undefined),
    { message: 'Enter at least one measurement' },
  )
  .refine((v) => (v.systolic === undefined) === (v.diastolic === undefined), {
    message: 'Enter both blood pressure numbers, or neither',
  })
  .refine((v) => v.systolic === undefined || v.diastolic === undefined || v.diastolic < v.systolic, {
    message: 'The lower blood pressure number must be smaller than the upper',
  });

export const confirmNoAllergiesInput = z.object({ kind: z.literal('confirm_no_allergies') });

export const addInput = z.discriminatedUnion('kind', [
  allergyInput,
  problemInput,
  medicationInput,
  confirmNoAllergiesInput,
]);

export const changeInput = z.object({
  kind: z.enum(['allergy', 'problem', 'medication']),
  itemId: z.string().min(1),
  /** allergy: remove | problem: resolve, reactivate | medication: stop, reactivate */
  action: z.enum(['remove', 'resolve', 'reactivate', 'stop']),
});

export type ChartAdd = z.infer<typeof addInput>;
export type ChartVitals = z.infer<typeof vitalsInput>;
export type ChartChange = z.infer<typeof changeInput>;
