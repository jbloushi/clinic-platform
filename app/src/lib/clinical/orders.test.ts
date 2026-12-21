import { describe, expect, it } from 'vitest';
import { MAX_ORDERS_PER_VISIT, MAX_ORDER_TEXT, normalizeOrders } from './orders-core';

describe('normalizeOrders', () => {
  it('keeps what the clinician entered, tidied', () => {
    const out = normalizeOrders([
      { type: 'lab', text: '  CBC   and ferritin ' },
      { type: 'imaging', text: 'Abdominal ultrasound' },
      { type: 'followup', text: 'Review in 2 weeks' },
      { type: 'prescription', text: 'Omeprazole — 20 mg daily' },
    ]);
    expect(out.rejected).toEqual([]);
    expect(out.orders).toEqual([
      { type: 'lab', text: 'CBC and ferritin' },
      { type: 'imaging', text: 'Abdominal ultrasound' },
      { type: 'followup', text: 'Review in 2 weeks' },
      { type: 'prescription', text: 'Omeprazole — 20 mg daily' },
    ]);
  });

  it('ignores blank lines but reports anything it cannot keep', () => {
    const out = normalizeOrders([
      { type: 'lab', text: '   ' },
      { type: 'physio', text: 'Back exercises' },
    ]);
    expect(out.orders).toEqual([]);
    expect(out.rejected).toEqual(['physio: Back exercises']);
  });

  it('caps the number of orders and the length of each, and says so', () => {
    const many = Array.from({ length: MAX_ORDERS_PER_VISIT + 2 }, (_, i) => ({ type: 'lab', text: `Test ${i}` }));
    const out = normalizeOrders(many);
    expect(out.orders).toHaveLength(MAX_ORDERS_PER_VISIT);
    expect(out.rejected).toHaveLength(2);
    expect(normalizeOrders([{ type: 'lab', text: 'x'.repeat(MAX_ORDER_TEXT + 50) }]).orders[0].text).toHaveLength(MAX_ORDER_TEXT);
  });
});
