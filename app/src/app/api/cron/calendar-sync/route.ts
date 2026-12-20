import { NextRequest, NextResponse } from 'next/server';
import { env } from '@/lib/env';
import { encryptionConfigured } from '@/lib/crypto';
import { reconcileAll } from '@/lib/calendar/sync';

export const dynamic = 'force-dynamic';

/**
 * Calendar sync repair + refresh. Run every 10 minutes (see
 * docs/PAYMENTS_AND_JOBS.md): re-sends entries that failed, removes entries for
 * bookings that are no longer confirmed, refreshes doctors' busy times.
 */
export async function POST(req: NextRequest) {
  if (!env.CRON_SECRET) return NextResponse.json({ error: 'cron_not_configured' }, { status: 503 });
  if (req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') !== env.CRON_SECRET) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  if (!encryptionConfigured()) return NextResponse.json({ ok: true, skipped: 'encryption_key_missing' });
  return NextResponse.json({ ok: true, ...(await reconcileAll()) });
}
