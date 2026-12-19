import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireStaff } from '@/lib/auth/guards';
import { isValidMobile, normalizeMobile } from '@/lib/auth/mobile';
import { sendPatientMessage } from '@/lib/messaging';

const bodySchema = z.object({ mobile: z.string().min(6), language: z.enum(['ar', 'en']).default('ar') });

/** Send a harmless test message through the configured transport — for checking the Chatwoot/WhatsApp setup. */
export async function POST(req: NextRequest) {
  const staff = await requireStaff(['admin']);
  const parsed = bodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'invalid_input' }, { status: 400 });
  const mobile = normalizeMobile(parsed.data.mobile);
  if (!isValidMobile(mobile)) return NextResponse.json({ error: 'invalid_mobile' }, { status: 400 });

  const result = await sendPatientMessage({
    mobile,
    kind: 'test',
    language: parsed.data.language,
    params: { sentBy: `${staff.firstName} ${staff.lastName}`.trim() || staff.email },
  });
  return NextResponse.json(result, { status: result.ok ? 200 : 502 });
}
