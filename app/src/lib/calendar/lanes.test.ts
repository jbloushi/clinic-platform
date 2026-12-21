import { describe, expect, it } from 'vitest';
import { layoutLanes } from './lanes';

const at = (h: number, m = 0) => new Date(Date.UTC(2031, 0, 1, h, m)).toISOString();
const visit = (id: string, from: [number, number?], to: [number, number?]) => ({ id, start: at(...from), end: at(...to) });

describe('layoutLanes', () => {
  it('leaves visits that do not overlap at full width', () => {
    const out = layoutLanes([visit('a', [9], [9, 20]), visit('b', [10], [10, 20])]);
    expect(out.map((o) => [o.appointment.id, o.lane, o.lanes])).toEqual([['a', 0, 1], ['b', 0, 1]]);
  });

  it('puts two overlapping visits side by side', () => {
    const out = layoutLanes([visit('a', [9], [9, 30]), visit('b', [9, 10], [9, 40])]);
    expect(out.map((o) => [o.appointment.id, o.lane, o.lanes])).toEqual([['a', 0, 2], ['b', 1, 2]]);
  });

  it('treats a visit that starts as another ends as separate, and keeps later visits full width', () => {
    const out = layoutLanes([visit('a', [9], [9, 30]), visit('b', [9, 10], [9, 20]), visit('c', [9, 30], [10]), visit('d', [11], [11, 20])]);
    const byId = Object.fromEntries(out.map((o) => [o.appointment.id, [o.lane, o.lanes]]));
    expect(byId).toEqual({ a: [0, 2], b: [1, 2], c: [0, 1], d: [0, 1] });
  });
});
