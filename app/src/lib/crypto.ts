import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { env } from '@/lib/env';

/**
 * Authenticated encryption (AES-256-GCM) for secrets we must keep to act on a
 * doctor's behalf — a Google refresh token, an Apple app-specific password.
 * Stored form: `v1.<iv>.<tag>.<ciphertext>` (base64url). Losing or changing
 * CALENDAR_TOKEN_ENCRYPTION_KEY makes saved connections unreadable, and the
 * doctor simply reconnects.
 */

function key(): Buffer {
  const hex = env.CALENDAR_TOKEN_ENCRYPTION_KEY;
  if (!/^[0-9a-fA-F]{64}$/.test(hex)) {
    throw new Error('CALENDAR_TOKEN_ENCRYPTION_KEY must be 64 hex characters (32 bytes). Generate one with: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"');
  }
  return Buffer.from(hex, 'hex');
}

export function encryptionConfigured(): boolean {
  return /^[0-9a-fA-F]{64}$/.test(env.CALENDAR_TOKEN_ENCRYPTION_KEY);
}

export function encryptJson(value: unknown): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  const b64 = (b: Buffer) => b.toString('base64url');
  return ['v1', b64(iv), b64(cipher.getAuthTag()), b64(data)].join('.');
}

export function decryptJson<T = unknown>(stored: string): T {
  const [version, iv, tag, data] = stored.split('.');
  if (version !== 'v1' || !iv || !tag || !data) throw new Error('Unrecognised encrypted value');
  const decipher = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  const plain = Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]);
  return JSON.parse(plain.toString('utf8')) as T;
}
