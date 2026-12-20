import { createHmac } from 'node:crypto';
import { prisma } from '@/lib/db';
import { env } from '@/lib/env';
import { decryptJson, encryptJson, encryptionConfigured } from '@/lib/crypto';
import { validateCivilId, type CivilIdProblem } from '@/lib/civil-id';

export type SetCivilIdResult =
  | { ok: true; last4: string; birthDate: string }
  | { ok: false; error: CivilIdProblem | 'in_use' | 'not_configured' | 'not_found' };

/** Keyed hash so a database leak doesn't hand out the (guessable) number space. */
export function civilIdHash(civilId: string): string {
  return createHmac('sha256', env.AUTH_SESSION_SECRET).update(`civil-id:${civilId}`).digest('hex');
}

/**
 * Validate and store a Civil ID on a patient identity.
 *
 * `in_use` is deliberately the same answer whoever holds the number, so the
 * form can't be used to find out whether a given person is a patient here.
 */
export async function setCivilId(identityId: string, raw: string, actor: string): Promise<SetCivilIdResult> {
  const checked = validateCivilId(raw);
  if (!checked.ok) return { ok: false, error: checked.problem };
  if (!encryptionConfigured()) return { ok: false, error: 'not_configured' };

  const hash = civilIdHash(checked.civilId);
  const clash = await prisma.patientIdentity.findUnique({ where: { civilIdHash: hash }, select: { id: true } });
  if (clash && clash.id !== identityId) return { ok: false, error: 'in_use' };

  const last4 = checked.civilId.slice(-4);
  try {
    await prisma.patientIdentity.update({
      where: { id: identityId },
      data: { civilIdEnc: encryptJson(checked.civilId), civilIdHash: hash, civilIdLast4: last4, civilIdSetAt: new Date() },
    });
  } catch (e: any) {
    if (e?.code === 'P2002') return { ok: false, error: 'in_use' };
    if (e?.code === 'P2025') return { ok: false, error: 'not_found' };
    throw e;
  }
  // Audit that it changed — never the number itself.
  await prisma.auditLog.create({
    data: { actor, action: 'patient.civil_id_set', target: identityId, metadata: JSON.stringify({ last4 }) },
  });
  return { ok: true, last4, birthDate: checked.birthDate };
}

export async function clearCivilId(identityId: string, actor: string): Promise<void> {
  await prisma.patientIdentity.update({
    where: { id: identityId },
    data: { civilIdEnc: null, civilIdHash: null, civilIdLast4: null, civilIdSetAt: null },
  });
  await prisma.auditLog.create({ data: { actor, action: 'patient.civil_id_cleared', target: identityId } });
}

/** Date of birth implied by the stored Civil ID, for registering the EMR record. */
export async function birthDateFromStoredCivilId(identityId: string): Promise<string | undefined> {
  const row = await prisma.patientIdentity.findUnique({ where: { id: identityId }, select: { civilIdEnc: true } });
  if (!row?.civilIdEnc || !encryptionConfigured()) return undefined;
  try {
    const checked = validateCivilId(decryptJson<string>(row.civilIdEnc));
    return checked.ok ? checked.birthDate : undefined;
  } catch {
    return undefined;
  }
}
