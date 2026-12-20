import { prisma } from '@/lib/db';
import { env } from '@/lib/env';

/**
 * Opt-in switch for the WhatsApp assistant. With ASSISTANT_ACTIVATION_PHRASE set, the assistant only
 * talks in a conversation after someone sends that phrase (optionally followed by what they want:
 * "/clinic book me a dermatology appointment"), and stops on the stop phrase or after a quiet spell.
 * Without the setting nothing here applies and the assistant answers everyone, as before.
 */

export type ActivationCommand = { kind: 'start'; rest: string } | { kind: 'stop' } | { kind: 'other' };

/** Does the text start with the phrase as a whole word? Case-insensitive, ignores surrounding spaces. */
function startsWithPhrase(text: string, phrase: string): string | null {
  const t = text.trim();
  const p = phrase.trim();
  if (!p || t.length < p.length) return null;
  if (t.slice(0, p.length).toLowerCase() !== p.toLowerCase()) return null;
  const next = t[p.length];
  if (next !== undefined && !/\s/.test(next)) return null;
  return t.slice(p.length).trim();
}

export function parseActivationCommand(text: string, startPhrase: string, stopPhrase: string): ActivationCommand {
  const stop = startsWithPhrase(text, stopPhrase);
  if (stop !== null && stop === '') return { kind: 'stop' };
  const start = startsWithPhrase(text, startPhrase);
  if (start !== null) return { kind: 'start', rest: start };
  return { kind: 'other' };
}

export const activationEnabled = () => env.ASSISTANT_ACTIVATION_PHRASE.trim().length > 0;

export async function activate(key: string): Promise<void> {
  const activeUntil = new Date(Date.now() + env.ASSISTANT_ACTIVE_MINUTES * 60_000);
  await prisma.assistantActivation.upsert({ where: { key }, create: { key, activeUntil }, update: { activeUntil } });
}

export async function deactivate(key: string): Promise<void> {
  await prisma.assistantActivation.deleteMany({ where: { key } });
  // Start the next activation from a clean conversation.
  await prisma.assistantSession.deleteMany({ where: { key } });
}

/** Is the assistant switched on here? Each answered message keeps it on for another stretch. */
export async function isActive(key: string): Promise<boolean> {
  const row = await prisma.assistantActivation.findUnique({ where: { key } });
  if (!row || row.activeUntil.getTime() < Date.now()) return false;
  await activate(key);
  return true;
}
