import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { prisma } from '@/lib/db';
import { env } from '@/lib/env';

/**
 * One-time login codes.
 *
 * A 6-digit code has a million values, which is only safe while guessing is
 * capped. So: every code dies after MAX_ATTEMPTS wrong tries, requesting a new
 * code revokes the old ones, and requests are throttled per number and per IP —
 * the last also because each WhatsApp authentication message costs money.
 *
 * Codes are stored as an HMAC keyed with the session secret, so a database
 * read doesn't hand out live login codes.
 */

export const OTP_TTL_MS = 10 * 60_000;
export const OTP_MAX_ATTEMPTS = 5;
const RESEND_COOLDOWN_MS = 60_000;
const MAX_PER_MOBILE_PER_HOUR = 5;
const MAX_PER_IP_PER_HOUR = 20;

export const MOCK_OTP_CODE = '123456';

function hashCode(mobile: string, code: string): string {
  return createHmac('sha256', env.AUTH_SESSION_SECRET).update(`${mobile}:${code}`).digest('hex');
}

export type IssueResult =
  | { ok: true; code: string; expiresAt: Date }
  | { ok: false; reason: 'cooldown'; retryAfterSec: number }
  | { ok: false; reason: 'too_many_requests'; retryAfterSec: number };

/**
 * Decide whether a code may be issued and create it. The caller delivers the
 * code and calls `revokeOtp` if delivery fails, so an unsent code never sits in
 * the table as a live credential.
 */
export async function issueOtp(mobile: string, requestIp: string | null): Promise<IssueResult> {
  const now = Date.now();
  const hourAgo = new Date(now - 60 * 60_000);

  const [latest, perMobile, perIp] = await Promise.all([
    prisma.otpCode.findFirst({ where: { mobile }, orderBy: { createdAt: 'desc' } }),
    prisma.otpCode.count({ where: { mobile, createdAt: { gte: hourAgo } } }),
    requestIp ? prisma.otpCode.count({ where: { requestIp, createdAt: { gte: hourAgo } } }) : Promise.resolve(0),
  ]);

  if (latest && now - latest.createdAt.getTime() < RESEND_COOLDOWN_MS) {
    return { ok: false, reason: 'cooldown', retryAfterSec: Math.ceil((RESEND_COOLDOWN_MS - (now - latest.createdAt.getTime())) / 1000) };
  }
  if (perMobile >= MAX_PER_MOBILE_PER_HOUR || perIp >= MAX_PER_IP_PER_HOUR) {
    return { ok: false, reason: 'too_many_requests', retryAfterSec: 3600 };
  }

  const code = env.OTP_MODE === 'mock' ? MOCK_OTP_CODE : String(randomInt(100000, 1_000_000));
  const expiresAt = new Date(now + OTP_TTL_MS);

  await prisma.$transaction([
    // A new code replaces any outstanding one for this number.
    prisma.otpCode.updateMany({
      where: { mobile, consumedAt: null, expiresAt: { gt: new Date(now) } },
      data: { expiresAt: new Date(now) },
    }),
    prisma.otpCode.create({
      data: { mobile, code: hashCode(mobile, code), expiresAt, requestIp },
    }),
  ]);

  return { ok: true, code, expiresAt };
}

/** Kill the newest live code for a number — used when delivery failed. */
export async function revokeOtp(mobile: string): Promise<void> {
  await prisma.otpCode.updateMany({
    where: { mobile, consumedAt: null, expiresAt: { gt: new Date() } },
    data: { expiresAt: new Date() },
  });
}

export type VerifyResult =
  | { ok: true }
  | { ok: false; reason: 'no_active_code' | 'locked' }
  | { ok: false; reason: 'invalid_code'; attemptsLeft: number };

export async function verifyOtp(mobile: string, code: string): Promise<VerifyResult> {
  const active = await prisma.otpCode.findFirst({
    where: { mobile, consumedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: 'desc' },
  });
  if (!active) return { ok: false, reason: 'no_active_code' };
  if (active.attempts >= OTP_MAX_ATTEMPTS) return { ok: false, reason: 'locked' };

  const expected = Buffer.from(active.code, 'hex');
  const given = Buffer.from(hashCode(mobile, code.trim()), 'hex');
  const match = expected.length === given.length && timingSafeEqual(expected, given);

  if (!match) {
    // Conditional increment so parallel guesses can't each see "4 used".
    const updated = await prisma.otpCode.updateMany({
      where: { id: active.id, attempts: { lt: OTP_MAX_ATTEMPTS } },
      data: { attempts: { increment: 1 } },
    });
    if (updated.count === 0) return { ok: false, reason: 'locked' };
    const attemptsLeft = OTP_MAX_ATTEMPTS - (active.attempts + 1);
    return attemptsLeft > 0 ? { ok: false, reason: 'invalid_code', attemptsLeft } : { ok: false, reason: 'locked' };
  }

  // Single use: only the request that flips consumedAt wins.
  const consumed = await prisma.otpCode.updateMany({
    where: { id: active.id, consumedAt: null },
    data: { consumedAt: new Date() },
  });
  return consumed.count === 1 ? { ok: true } : { ok: false, reason: 'no_active_code' };
}

/** Best-effort client IP behind a reverse proxy. */
export function requestIpFrom(headers: Headers): string | null {
  const forwarded = headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return forwarded || headers.get('x-real-ip') || null;
}
