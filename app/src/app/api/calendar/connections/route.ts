import { NextRequest, NextResponse } from 'next/server';
import { requireStaff } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';
import { publicView, resolveSpecialist } from '@/lib/calendar/access';

export async function GET(req: NextRequest) {
  const staff = await requireStaff(['doctor', 'admin']);
  const specialist = resolveSpecialist(staff, new URL(req.url).searchParams.get('doctor'));
  if (!specialist) return NextResponse.json({ connections: [] });
  const rows = await prisma.calendarConnection.findMany({ where: { specialistOpenemrUuid: specialist }, orderBy: { createdAt: 'asc' } });
  return NextResponse.json({ connections: rows.map(publicView) });
}
