import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { env } from '@/lib/env';
import { isValidMobile, normalizeMobile } from '@/lib/auth/mobile';
import { MOCK_OTP_CODE, issueOtp, requestIpFrom, revokeOtp } from '@/lib/auth/otp';
import { sendOtpMessage } from '@/lib/messaging';

const bodySchema = z.object({ mobile: z.string().min(6) });

export async function POST(req: NextRequest) {
  const parsed = bodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'invalid_input' }, { status: 400 });

  const mobile = normalizeMobile(parsed.data.mobile);
  if (!isValidMobile(mobile)) return NextResponse.json({ error: 'invalid_mobile' }, { status: 400 });

  if (env.OTP_MODE === 'mock' && env.APP_ENV === 'production') {
    // A fixed code in production would let anyone sign in as anyone.
    return NextResponse.json({ error: 'otp_not_configured' }, { status: 503 });
  }

  const issued = await issueOtp(mobile, requestIpFrom(req.headers));
  if (!issued.ok) {
    return NextResponse.json(
      { error: issued.reason, retryAfterSec: issued.retryAfterSec },
      { status: 429, headers: { 'Retry-After': String(issued.retryAfterSec) } },
    );
  }

  if (env.OTP_MODE !== 'mock') {
    try {
      await sendOtpMessage(mobile, issued.code);
    } catch (e: any) {
      await revokeOtp(mobile);
      console.error('[otp] delivery failed:', e);
      return NextResponse.json({ error: 'otp_delivery_failed' }, { status: 502 });
    }
  }

  return NextResponse.json({ ok: true, mobile, mock: env.OTP_MODE === 'mock' ? MOCK_OTP_CODE : undefined });
}
