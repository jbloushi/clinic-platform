import { clinicDayKey } from '@/lib/clinic-time';

export type ReportAppointment = { start: string; status: string; practitionerId: string };
export type ReportPayment = { amountMinor: number; refundedMinor: number; method: string; status: string };

export type VisitCounts = { total: number; confirmed: number; completed: number; cancelled: number; noShow: number; other: number };

const empty = (): VisitCounts => ({ total: 0, confirmed: 0, completed: 0, cancelled: 0, noShow: 0, other: 0 });

function count(into: VisitCounts, status: string) {
  into.total += 1;
  if (status === 'confirmed' || status === 'checked_in') into.confirmed += 1;
  else if (status === 'completed') into.completed += 1;
  else if (status === 'cancelled') into.cancelled += 1;
  else if (status === 'no_show') into.noShow += 1;
  else into.other += 1;
}

/** Of the visits that are over, the share the patient missed. Null when none are over yet. */
export function noShowRate(c: VisitCounts): number | null {
  const over = c.completed + c.noShow;
  return over === 0 ? null : c.noShow / over;
}

export function summarizeVisits(appointments: ReportAppointment[]) {
  const totals = empty();
  const byDoctor = new Map<string, VisitCounts>();
  const byDay = new Map<string, VisitCounts>();
  for (const a of appointments) {
    count(totals, a.status);
    const d = byDoctor.get(a.practitionerId) ?? empty();
    count(d, a.status);
    byDoctor.set(a.practitionerId, d);
    const day = clinicDayKey(a.start);
    const dd = byDay.get(day) ?? empty();
    count(dd, a.status);
    byDay.set(day, dd);
  }
  return {
    totals,
    byDoctor: [...byDoctor.entries()].map(([practitionerId, counts]) => ({ practitionerId, counts })).sort((a, b) => b.counts.total - a.counts.total),
    byDay: [...byDay.entries()].map(([day, counts]) => ({ day, counts })).sort((a, b) => a.day.localeCompare(b.day)),
  };
}

/** Money in, minus money returned. Only payments that succeeded (or were later refunded) count as collected. */
export function summarizePayments(payments: ReportPayment[]) {
  let collectedMinor = 0;
  let refundedMinor = 0;
  let cashMinor = 0;
  let onlineMinor = 0;
  for (const p of payments) {
    if (p.status !== 'succeeded' && p.status !== 'refunded') continue;
    const net = p.amountMinor - p.refundedMinor;
    collectedMinor += net;
    refundedMinor += p.refundedMinor;
    if (p.method === 'cash') cashMinor += net;
    else onlineMinor += net;
  }
  return { collectedMinor, refundedMinor, cashMinor, onlineMinor };
}

const csvCell = (v: string | number) => {
  const s = String(v);
  // A cell starting with = + - @ is read as a formula by spreadsheets; prefix it so it stays text.
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export function toCsv(header: string[], rows: (string | number)[][]): string {
  return [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
