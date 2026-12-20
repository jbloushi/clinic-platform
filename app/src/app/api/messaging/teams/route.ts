import { NextResponse } from 'next/server';
import { requireStaff } from '@/lib/auth/guards';
import { listTeams } from '@/lib/chatwoot';

/** Chatwoot teams, for mapping departments to handover teams. Empty when Chatwoot isn't connected. */
export async function GET() {
  await requireStaff(['admin']);
  try {
    return NextResponse.json({ teams: await listTeams() });
  } catch (error: any) {
    return NextResponse.json({ teams: [], error: error?.message ?? 'chatwoot_unreachable' });
  }
}
