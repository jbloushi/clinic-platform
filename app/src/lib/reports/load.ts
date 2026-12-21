import { addDays, clinicDayRange, clinicTodayKey, type DayKey } from '@/lib/clinic-time';
import { getDataProvider } from '@/lib/data';
import { prisma } from '@/lib/db';
import { noShowRate, summarizePayments, summarizeVisits } from './summary';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
export const MAX_REPORT_DAYS = 366;

/** The report period from the query string: a valid, ordered, capped range, defaulting to the last 30 days. */
export function reportRange(from?: string, to?: string): { from: DayKey; to: DayKey } {
  const today = clinicTodayKey();
  const end = to && DAY.test(to) ? (to as DayKey) : today;
  let start = from && DAY.test(from) ? (from as DayKey) : addDays(end, -29);
  if (start > end) start = end;
  const earliest = addDays(end, -(MAX_REPORT_DAYS - 1));
  if (start < earliest) start = earliest;
  return { from: start, to: end };
}

export async function loadReport(range: { from: DayKey; to: DayKey }) {
  const dp = getDataProvider();
  const period = clinicDayRange(range.from, range.to);
  const [appointments, practitioners, payments] = await Promise.all([
    dp.getAppointments({ from: range.from, to: range.to }),
    dp.getPractitioners({ activeOnly: false }).catch(() => []),
    prisma.payment.findMany({
      where: { createdAt: { gte: period.start, lt: period.end } },
      select: { amountMinor: true, refundedMinor: true, method: true, status: true },
    }),
  ]);
  const names = new Map(practitioners.map((p) => [p.id, `${p.title} ${p.firstName} ${p.lastName}`.trim()]));
  const visits = summarizeVisits(appointments.map((a) => ({ start: a.start, status: a.status, practitionerId: a.practitionerId })));
  return {
    range,
    visits,
    noShowRate: noShowRate(visits.totals),
    money: summarizePayments(payments),
    doctorName: (id: string) => names.get(id) ?? 'Unknown doctor',
  };
}
