import { prisma } from '@/lib/db';
import { clinicDayRange, type DayKey } from '@/lib/clinic-time';

const toDay = (d: Date) => d.toISOString().slice(0, 10) as DayKey;
const fromDay = (key: string) => new Date(`${key}T00:00:00.000Z`);

/** Busy ranges for a doctor's days away that overlap [from, to] (clinic day keys), shaped like booked appointments. */
export async function getTimeOffRanges(specialistId: string, from: DayKey, to: DayKey): Promise<{ start: number; end: number }[]> {
  const rows = await prisma.timeOff.findMany({
    where: { specialistId, startDate: { lte: fromDay(to) }, endDate: { gte: fromDay(from) } },
    select: { startDate: true, endDate: true },
  });
  return rows.map((r) => {
    const range = clinicDayRange(toDay(r.startDate), toDay(r.endDate));
    return { start: range.start.getTime(), end: range.end.getTime() };
  });
}

export type TimeOffEntry = { id: string; startDate: string; endDate: string; reason: string | null };

export async function listTimeOff(specialistId: string, fromDay_: string): Promise<TimeOffEntry[]> {
  const rows = await prisma.timeOff.findMany({
    where: { specialistId, endDate: { gte: fromDay(fromDay_) } },
    orderBy: { startDate: 'asc' },
  });
  return rows.map((r) => ({ id: r.id, startDate: toDay(r.startDate), endDate: toDay(r.endDate), reason: r.reason }));
}

export async function addTimeOff(input: { specialistId: string; startDate: string; endDate: string; reason?: string; createdBy: string }) {
  return prisma.timeOff.create({
    data: {
      specialistId: input.specialistId,
      startDate: fromDay(input.startDate),
      endDate: fromDay(input.endDate),
      reason: input.reason?.trim() || null,
      createdBy: input.createdBy,
    },
  });
}

export async function removeTimeOff(specialistId: string, id: string): Promise<boolean> {
  return (await prisma.timeOff.deleteMany({ where: { id, specialistId } })).count > 0;
}
