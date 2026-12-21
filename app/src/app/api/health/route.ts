import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { dataProviderKind, env } from '@/lib/env';
import { messagingStatus } from '@/lib/messaging';

export const dynamic = 'force-dynamic';

type Check = { ok: boolean; detail?: string };

/**
 * Liveness and dependency check.
 *
 * Reports each dependency separately rather than a single boolean, because they
 * fail independently and the response is meant to say *what* is wrong. The
 * platform DB is the only hard requirement — without it nothing works — so it
 * alone decides the HTTP status.
 *
 * No authentication: it exposes only whether things are configured and
 * reachable, never credentials or patient data, and a monitor has to be able to
 * call it while the app is broken.
 */
export async function GET() {
  const database = await checkDatabase();

  const messaging = messagingStatus();
  const notifications: Check = { ok: messaging.ready, detail: messaging.detail };

  return NextResponse.json(
    {
      ok: database.ok,
      environment: env.APP_ENV,
      dataSource: dataProviderKind,
      writesAllowed: env.ALLOW_WRITES,
      checks: { database, notifications },
      time: new Date().toISOString(),
    },
    { status: database.ok ? 200 : 503 },
  );
}

async function checkDatabase(): Promise<Check> {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return { ok: true };
  } catch (e: any) {
    return { ok: false, detail: e?.message ?? 'unreachable' };
  }
}
