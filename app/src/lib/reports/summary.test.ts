import { describe, expect, it } from 'vitest';
import { noShowRate, summarizePayments, summarizeVisits, toCsv } from './summary';

const at = (day: string, hour = 9) => `${day}T${String(hour - 3).padStart(2, '0')}:00:00.000Z`; // Kuwait is UTC+3

describe('summarizeVisits', () => {
  const appts = [
    { start: at('2031-03-01'), status: 'completed', practitionerId: 'a' },
    { start: at('2031-03-01', 10), status: 'no_show', practitionerId: 'a' },
    { start: at('2031-03-01', 11), status: 'cancelled', practitionerId: 'b' },
    { start: at('2031-03-02'), status: 'confirmed', practitionerId: 'b' },
    { start: at('2031-03-02', 10), status: 'completed', practitionerId: 'b' },
  ];

  it('counts by status, doctor and clinic day', () => {
    const s = summarizeVisits(appts);
    expect(s.totals).toMatchObject({ total: 5, completed: 2, noShow: 1, cancelled: 1, confirmed: 1 });
    expect(s.byDoctor.find((d) => d.practitionerId === 'a')?.counts.total).toBe(2);
    expect(s.byDay.map((d) => [d.day, d.counts.total])).toEqual([['2031-03-01', 3], ['2031-03-02', 2]]);
  });

  it('measures no-shows against visits that are over, not against everything booked', () => {
    expect(noShowRate(summarizeVisits(appts).totals)).toBeCloseTo(1 / 3);
    expect(noShowRate(summarizeVisits([{ start: at('2031-03-05'), status: 'confirmed', practitionerId: 'a' }]).totals)).toBeNull();
  });
});

describe('summarizePayments', () => {
  it('counts what stayed collected, split by cash and online, and ignores unpaid and failed', () => {
    const s = summarizePayments([
      { amountMinor: 25000, refundedMinor: 0, method: 'card_mock', status: 'succeeded' },
      { amountMinor: 30000, refundedMinor: 30000, method: 'card_mock', status: 'refunded' },
      { amountMinor: 15000, refundedMinor: 5000, method: 'cash', status: 'succeeded' },
      { amountMinor: 99999, refundedMinor: 0, method: 'card_mock', status: 'pending' },
      { amountMinor: 88888, refundedMinor: 0, method: 'card_mock', status: 'failed' },
    ]);
    expect(s).toEqual({ collectedMinor: 35000, refundedMinor: 35000, cashMinor: 10000, onlineMinor: 25000 });
  });
});

describe('toCsv', () => {
  it('quotes awkward cells and defuses spreadsheet formulas', () => {
    expect(toCsv(['a', 'b'], [['x,y', 'say "hi"'], ['=SUM(A1)', 3]])).toBe('a,b\r\n"x,y","say ""hi"""\r\n\'=SUM(A1),3\r\n');
  });
});
