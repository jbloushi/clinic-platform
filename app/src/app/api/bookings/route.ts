import { NextResponse } from 'next/server';

/**
 * Retired. This endpoint used to create a confirmed booking directly, with no
 * booking-policy checks and with "card" simply marked as paid. Every booking now
 * goes through `POST /api/booking-holds` → details → `…/finalize`, so policies
 * and required online payment cannot be skipped.
 */
export function POST() {
  return NextResponse.json(
    { error: 'endpoint_retired', use: '/api/booking-holds' },
    { status: 410 },
  );
}
