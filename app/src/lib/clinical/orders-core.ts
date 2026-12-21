/**
 * What a clinician can order while signing a visit, and the rules for turning
 * what the screen sends into rows. Pure, so it can be tested without a database.
 */

export const ORDER_TYPES = ['lab', 'imaging', 'followup', 'prescription'] as const;
export type OrderType = (typeof ORDER_TYPES)[number];
export type OrderStatus = 'ordered' | 'done' | 'cancelled';

export const ORDER_TYPE_LABEL: Record<OrderType, string> = {
  lab: 'Lab test',
  imaging: 'Imaging',
  followup: 'Follow-up',
  prescription: 'Prescription',
};

export const MAX_ORDERS_PER_VISIT = 30;
export const MAX_ORDER_TEXT = 500;

export type RawOrder = { type: string; text: string };

export type NormalizedOrders = {
  orders: { type: OrderType; text: string }[];
  /** Lines we could not keep (empty, unknown kind, too many) so the clinician can be told. */
  rejected: string[];
};

const isOrderType = (value: string): value is OrderType => (ORDER_TYPES as readonly string[]).includes(value);

/** Trims, drops empties, refuses unknown kinds and caps the count, saying what was refused. */
export function normalizeOrders(raw: RawOrder[]): NormalizedOrders {
  const orders: NormalizedOrders['orders'] = [];
  const rejected: string[] = [];
  for (const item of raw) {
    const text = item.text.replace(/\s+/g, ' ').trim();
    if (!text) continue;
    if (!isOrderType(item.type)) {
      rejected.push(`${item.type}: ${text.slice(0, 60)}`);
      continue;
    }
    if (orders.length >= MAX_ORDERS_PER_VISIT) {
      rejected.push(`over the limit of ${MAX_ORDERS_PER_VISIT} orders: ${text.slice(0, 60)}`);
      continue;
    }
    orders.push({ type: item.type, text: text.slice(0, MAX_ORDER_TEXT) });
  }
  return { orders, rejected };
}
