import { NextRequest, NextResponse } from 'next/server';
import { requireStaff } from '@/lib/auth/guards';
import { describePolicy, resolvePolicy } from '@/lib/booking/policy';

/** "What applies to a booking for this branch + department + service?" — for the editor's checker. */
export async function GET(req: NextRequest) {
  await requireStaff(['admin', 'reception']);
  const { searchParams } = new URL(req.url);
  const policy = await resolvePolicy({
    branchId: searchParams.get('branchId') || undefined,
    departmentId: searchParams.get('departmentId') || undefined,
    serviceId: searchParams.get('serviceId') || undefined,
  });
  return NextResponse.json({ policy, summary: { en: describePolicy(policy, 'en'), ar: describePolicy(policy, 'ar') } });
}
