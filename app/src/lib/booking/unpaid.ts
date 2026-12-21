/**
 * Where an unpaid booking stands, for the patient's My visits list:
 *  - `open`   — still reserved; the patient can pay now.
 *  - `lapsed` — the time ran out and the slot is, or is about to be, released.
 *               The cleanup job marks these expired later; until then the row
 *               still reads as held, so the screen has to say so itself.
 *  - `null`   — not an unpaid booking at all.
 */
export type UnpaidState = 'open' | 'lapsed' | null;

export function unpaidState(status: string, holdExpiresAt: Date, now = new Date()): UnpaidState {
  if (status !== 'held' && status !== 'pending_payment') return null;
  return holdExpiresAt.getTime() > now.getTime() ? 'open' : 'lapsed';
}
