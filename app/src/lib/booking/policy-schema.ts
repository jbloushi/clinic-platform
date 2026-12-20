import { z } from 'zod';
import { POLICY_FIELDS, type PolicyField } from './policy-rules';

/**
 * Request validation for policy edits, generated from POLICY_FIELDS so the
 * editor, the API and the limits can't drift apart. `null` means "inherit"
 * (only meaningful on overrides).
 */
function fieldSchema(field: (typeof POLICY_FIELDS)[number]) {
  if (field.kind === 'boolean') return z.boolean();
  if (field.kind === 'minutesList') {
    return z.array(z.number().int().min(field.min ?? 1).max(field.max ?? 100000)).max(6);
  }
  return z.number().int().min(field.min ?? 0).max(field.max ?? 100000);
}

const shape = Object.fromEntries(POLICY_FIELDS.map((f) => [f.key, fieldSchema(f).nullable().optional()])) as Record<
  PolicyField,
  z.ZodOptional<z.ZodNullable<z.ZodTypeAny>>
>;

export const policyFieldsSchema = z.object(shape);

/** The clinic default must set every field. */
export const clinicPolicySchema = z.object(
  Object.fromEntries(POLICY_FIELDS.map((f) => [f.key, fieldSchema(f)])) as Record<PolicyField, z.ZodTypeAny>,
);

export const createOverrideSchema = policyFieldsSchema.extend({
  scope: z.enum(['BRANCH', 'DEPARTMENT', 'SERVICE']),
  scopeId: z.string().min(1),
  note: z.string().max(500).optional(),
  active: z.boolean().optional(),
});

export const updateOverrideSchema = policyFieldsSchema.extend({
  note: z.string().max(500).nullable().optional(),
  active: z.boolean().optional(),
});

/** Strip undefined so Prisma leaves untouched fields alone; keep null (= inherit). */
export function policyData(input: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of POLICY_FIELDS) {
    if (input[f.key] !== undefined) out[f.key] = input[f.key] === null ? null : input[f.key];
  }
  return out;
}
