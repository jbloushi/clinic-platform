import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { requireStaff } from '@/lib/auth/guards';
import { isValidMobile, normalizeMobile } from '@/lib/auth/mobile';
import { handleIncoming } from '@/lib/assistant/engine';
import type { Turn } from '@/lib/assistant/session';

/**
 * Staff chat simulator for the assistant: talk to it as a patient without
 * WhatsApp. Uses the real engine and the real booking/payment code (so it
 * creates real bookings for the number you give it) but delivers replies back
 * here instead of sending anything.
 */
const bodySchema = z.object({ mobile: z.string().min(6), text: z.string().max(1000).optional(), reset: z.boolean().optional() });

async function view(key: string) {
  const row = await prisma.assistantSession.findUnique({ where: { key } });
  return { history: ((row?.history as unknown as Turn[]) ?? []).slice(-40), stage: row?.stage ?? 'idle', handedOver: row?.handedOver ?? false, language: row?.language ?? 'ar' };
}

export async function GET(req: NextRequest) {
  await requireStaff(['admin', 'reception']);
  const mobile = normalizeMobile(new URL(req.url).searchParams.get('mobile') ?? '');
  if (!isValidMobile(mobile)) return NextResponse.json({ error: 'invalid_mobile' }, { status: 400 });
  return NextResponse.json(await view(`sim:${mobile}`));
}

export async function POST(req: NextRequest) {
  await requireStaff(['admin', 'reception']);
  const parsed = bodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'invalid_input' }, { status: 400 });
  const mobile = normalizeMobile(parsed.data.mobile);
  if (!isValidMobile(mobile)) return NextResponse.json({ error: 'invalid_mobile' }, { status: 400 });
  const key = `sim:${mobile}`;

  if (parsed.data.reset) {
    await prisma.assistantSession.deleteMany({ where: { key } });
    return NextResponse.json(await view(key));
  }
  if (!parsed.data.text?.trim()) return NextResponse.json({ error: 'empty' }, { status: 400 });

  const startedAt = new Date();
  const replies: string[] = [];
  await handleIncoming({ key, mobile, text: parsed.data.text, say: async (t) => void replies.push(t) });

  // Confirmations are sent just after the booking returns; give them a moment to land.
  await new Promise((resolve) => setTimeout(resolve, 700));
  // Messages the booking triggers (payment link, confirmation…) go through the
  // messaging module, not the chat; show them in the transcript too.
  const triggered = await prisma.outboundMessage.findMany({
    where: { mobile, createdAt: { gte: startedAt }, kind: { not: 'bot_reply' } },
    orderBy: { createdAt: 'asc' },
  });
  if (triggered.length > 0) {
    const row = await prisma.assistantSession.findUnique({ where: { key } });
    const history = ((row?.history as unknown as Turn[]) ?? []).concat(triggered.map((m) => ({ role: 'assistant' as const, text: m.body, at: m.createdAt.toISOString() })));
    await prisma.assistantSession.update({ where: { key }, data: { history: history.slice(-24) as unknown as Prisma.InputJsonValue } });
    replies.push(...triggered.map((m) => m.body));
  }
  return NextResponse.json({ replies, ...(await view(key)) });
}
