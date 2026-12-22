import type { BookingHold } from '@prisma/client';
import { prisma } from '@/lib/db';
import { env } from '@/lib/env';
import { getDataProvider } from '@/lib/data';
import { getPractitionerMobile } from '@/lib/data/practitioner-contact';
import { approvalDeadline, deadlineToShow, paymentDeadline } from '@/lib/booking/policy-rules';
import { policyForHold } from '@/lib/booking/policy';
import { isMessagingEnabled, sendPatientMessage } from '@/lib/messaging';
import {
  formatWhen,
  notifyApprovalLapsed,
  notifyApprovalRequested,
  notifyBookingApproved,
  notifyBookingDeclined,
} from '@/lib/notify';

/**
 * Bookings that need approval.
 *
 *   held (state: required) ──patient sends request──▶ pending_approval (requested)
 *        requested ──approve──▶ pending_payment (approved) ──paid──▶ confirmed
 *        requested ──decline──▶ cancelled (declined)       patient is offered other times
 *        requested ──deadline──▶ expired (lapsed)          patient is offered other times
 *
 * The slot stays locked while a request waits. Nothing can be paid or confirmed
 * until it is approved: `beginCardPayment` and `finalizeBooking` both refuse a hold
 * whose approval state is `required` or `requested`.
 */

/** True while a hold still needs a yes before it may be paid or confirmed. */
export function awaitingApproval(hold: { approvalState: string | null }): boolean {
  return hold.approvalState === 'required' || hold.approvalState === 'requested';
}

export type RequestResult =
  | { ok: true; deadline: Date; alreadyRequested: boolean }
  | { ok: false; reason: 'not_found' | 'not_needed' | 'not_active' | 'expired' | 'too_soon' };

/** The patient sends the request. Idempotent: asking twice returns the same deadline. */
export async function requestApproval(holdId: string, patientIdentityId: string): Promise<RequestResult> {
  const hold = await prisma.bookingHold.findUnique({ where: { id: holdId } });
  if (!hold || hold.patientIdentityId !== patientIdentityId) return { ok: false, reason: 'not_found' };
  if (hold.status === 'pending_approval' && hold.approvalState === 'requested' && hold.approvalDeadlineAt) {
    return { ok: true, deadline: hold.approvalDeadlineAt, alreadyRequested: true };
  }
  if (hold.approvalState !== 'required') return { ok: false, reason: 'not_needed' };
  if (hold.status !== 'held') return { ok: false, reason: 'not_active' };

  const now = new Date();
  if (hold.holdExpiresAt < now) return { ok: false, reason: 'expired' };
  const deadline = approvalDeadline(await policyForHold(hold), now, hold.startAt);
  if (!deadline) return { ok: false, reason: 'too_soon' };

  const moved = await prisma.bookingHold.updateMany({
    where: { id: hold.id, status: 'held', approvalState: 'required' },
    data: { status: 'pending_approval', approvalState: 'requested', approvalRequestedAt: now, approvalDeadlineAt: deadline, holdExpiresAt: deadline },
  });
  if (moved.count === 0) return requestApproval(holdId, patientIdentityId);

  await prisma.bookingChange.create({
    data: { bookingId: hold.id, type: 'APPROVAL_REQUESTED', changedById: `patient:${patientIdentityId}`, newData: { deadline: deadline.toISOString() } },
  });
  void notifyApprovalRequested(hold.id, deadline);
  void alertStaffOfRequest(hold.id, deadline);
  return { ok: true, deadline, alreadyRequested: false };
}

export type Decider = { id: string; role: string; practitionerId?: string | null };
export type DecisionResult =
  | { ok: true; outcome: 'approved' | 'confirmed' | 'declined' }
  | { ok: false; reason: 'not_found' | 'forbidden' | 'already_decided' | 'lapsed' };

/** Reception and admins may answer any request; a doctor only their own. */
export function mayDecide(staff: Decider, hold: Pick<BookingHold, 'practitionerId'>): boolean {
  if (staff.role === 'admin' || staff.role === 'reception') return true;
  return staff.role === 'doctor' && Boolean(staff.practitionerId) && staff.practitionerId === hold.practitionerId;
}

/**
 * Approve or decline. The first answer wins: the status change is a single guarded
 * update, so a doctor and reception clicking together cannot both succeed.
 */
export async function decideApproval(input: { holdId: string; decision: 'approve' | 'decline'; staff: Decider; note?: string }): Promise<DecisionResult> {
  const { holdId, decision, staff } = input;
  const hold = await prisma.bookingHold.findUnique({ where: { id: holdId } });
  if (!hold || !hold.approvalState) return { ok: false, reason: 'not_found' };
  if (!mayDecide(staff, hold)) return { ok: false, reason: 'forbidden' };

  const now = new Date();
  const actor = `staff:${staff.id}`;
  const note = input.note?.trim().slice(0, 300) || null;
  const open = { id: holdId, status: 'pending_approval', approvalState: 'requested', approvalDeadlineAt: { gt: now } };

  if (decision === 'decline') {
    const done = await prisma.bookingHold.updateMany({
      where: open,
      data: { status: 'cancelled', approvalState: 'declined', approvalDecidedAt: now, approvalDecidedBy: actor, approvalNote: note, activeSlotKey: null },
    });
    if (done.count === 0) return notDecided(holdId);
    await prisma.practitionerSlotLock.deleteMany({ where: { holdId } });
    await prisma.bookingChange.create({ data: { bookingId: holdId, type: 'APPROVAL_DECLINED', changedById: actor, newData: { note } } });
    void notifyBookingDeclined(holdId);
    return { ok: true, outcome: 'declined' };
  }

  const policy = await policyForHold(hold);
  const free = (hold.servicePriceSnapshot ?? 0) === 0 || !policy.paymentRequired;
  const payBy = paymentDeadline(policy, now, hold.startAt);
  const done = await prisma.bookingHold.updateMany({
    where: open,
    data: {
      status: 'pending_payment',
      approvalState: 'approved',
      approvalDecidedAt: now,
      approvalDecidedBy: actor,
      approvalNote: note,
      holdExpiresAt: payBy ?? new Date(now.getTime() + 30 * 60_000),
    },
  });
  if (done.count === 0) return notDecided(holdId);
  await prisma.bookingChange.create({ data: { bookingId: holdId, type: 'APPROVAL_APPROVED', changedById: actor, newData: { note } } });

  if (free) {
    // Nothing to pay online: the approval is the confirmation.
    const { confirmWithoutOnlinePayment } = await import('@/lib/booking/actions');
    await confirmWithoutOnlinePayment(holdId);
    return { ok: true, outcome: 'confirmed' };
  }

  const { beginCardPayment } = await import('@/lib/payments/checkout');
  const begun = await beginCardPayment(holdId);
  if (begun.ok) {
    await prisma.bookingChange.create({
      data: { bookingId: holdId, type: 'PAYMENT_LINK_SENT', changedById: 'system', newData: { deadline: begun.deadline.toISOString() } },
    });
    void notifyBookingApproved(holdId, begun.deadline);
  }
  return { ok: true, outcome: 'approved' };
}

async function notDecided(holdId: string): Promise<DecisionResult> {
  const now = await prisma.bookingHold.findUnique({ where: { id: holdId }, select: { approvalState: true, approvalDeadlineAt: true, status: true } });
  if (now?.approvalState === 'approved' || now?.approvalState === 'declined') return { ok: false, reason: 'already_decided' };
  return { ok: false, reason: 'lapsed' };
}

/** Release requests nobody answered in time, and tell the patient with other options. Returns how many. */
export async function lapseUnanswered(now = new Date()): Promise<number> {
  const stale = await prisma.bookingHold.findMany({
    where: { status: 'pending_approval', approvalState: 'requested', approvalDeadlineAt: { lt: now } },
    select: { id: true },
    take: 200,
  });
  let lapsed = 0;
  for (const { id } of stale) {
    const done = await prisma.bookingHold.updateMany({
      where: { id, status: 'pending_approval', approvalState: 'requested' },
      data: { status: 'expired', approvalState: 'lapsed', activeSlotKey: null },
    });
    if (done.count === 0) continue;
    await prisma.practitionerSlotLock.deleteMany({ where: { holdId: id } });
    await prisma.bookingChange.create({ data: { bookingId: id, type: 'APPROVAL_LAPSED', changedById: 'system:cron', newData: {} } });
    void notifyApprovalLapsed(id);
    lapsed += 1;
  }
  return lapsed;
}

export type PendingRequest = {
  id: string;
  patientName: string;
  patientMobile: string | null;
  forName: string | null;
  doctorId: string;
  doctorName: string;
  serviceName: string;
  branchName: string | null;
  startAt: Date;
  requestedAt: Date | null;
  deadline: Date | null;
  reason: string | null;
  priceMinor: number;
};

/** Requests waiting for an answer, soonest deadline first. A doctor passes their own id to see only theirs. */
export async function listPendingRequests(opts: { practitionerId?: string } = {}): Promise<PendingRequest[]> {
  const holds = await prisma.bookingHold.findMany({
    where: { status: 'pending_approval', approvalState: 'requested', ...(opts.practitionerId ? { practitionerId: opts.practitionerId } : {}) },
    orderBy: { approvalDeadlineAt: 'asc' },
    take: 200,
  });
  if (holds.length === 0) return [];
  const identities = new Map(
    (await prisma.patientIdentity.findMany({ where: { id: { in: holds.map((h) => h.patientIdentityId).filter((v): v is string => Boolean(v)) } } })).map((i) => [i.id, i]),
  );
  const dependents = new Map(
    (await prisma.patientDependent.findMany({ where: { id: { in: holds.map((h) => h.dependentId).filter((v): v is string => Boolean(v)) } } })).map((d) => [d.id, d]),
  );
  const dp = getDataProvider();
  const doctors = new Map<string, string>();
  await Promise.all(
    [...new Set(holds.map((h) => h.practitionerId))].map(async (id) => {
      const p = await dp.getPractitionerById(id).catch(() => null);
      doctors.set(id, p ? `${p.title} ${p.firstName} ${p.lastName}`.trim() : 'Doctor');
    }),
  );
  return holds.map((h) => {
    const who = h.patientIdentityId ? identities.get(h.patientIdentityId) : undefined;
    const dep = h.dependentId ? dependents.get(h.dependentId) : undefined;
    return {
      id: h.id,
      patientName: [who?.firstName, who?.lastName].filter(Boolean).join(' ') || 'Patient',
      patientMobile: who?.mobile ?? null,
      forName: dep ? `${dep.firstName} ${dep.lastName}` : null,
      doctorId: h.practitionerId,
      doctorName: h.practitionerNameSnapshot ?? doctors.get(h.practitionerId) ?? 'Doctor',
      serviceName: h.serviceNameSnapshot ?? 'Appointment',
      branchName: h.branchNameSnapshot,
      startAt: h.startAt,
      requestedAt: h.approvalRequestedAt,
      deadline: h.approvalDeadlineAt,
      reason: h.reason,
      priceMinor: h.servicePriceSnapshot ?? 0,
    };
  });
}

/** Tell the doctor (if their number is on file) and the branch's front desk (if it has a phone) that a request is waiting. */
async function alertStaffOfRequest(holdId: string, deadline: Date): Promise<void> {
  if (!isMessagingEnabled()) return;
  try {
    const hold = await prisma.bookingHold.findUnique({ where: { id: holdId } });
    if (!hold) return;
    const [identity, branch, doctorMobile] = await Promise.all([
      hold.patientIdentityId ? prisma.patientIdentity.findUnique({ where: { id: hold.patientIdentityId }, select: { firstName: true, lastName: true } }) : null,
      hold.branchId ? prisma.branch.findUnique({ where: { id: hold.branchId }, select: { phone: true } }) : null,
      getPractitionerMobile(hold.practitionerId),
    ]);
    const base = env.APP_PUBLIC_URL.replace(/\/$/, '');
    const who = [identity?.firstName, identity?.lastName].filter(Boolean).join(' ') || 'A patient';
    const summary = `New booking request: ${who} for ${hold.serviceNameSnapshot ?? 'an appointment'} with ${hold.practitionerNameSnapshot ?? 'a doctor'}, ${formatWhen(hold.startAt, 'en')}. Please answer by ${formatWhen(deadlineToShow(deadline), 'en')}.`;
    const { normalizeMobile } = await import('@/lib/auth/mobile');
    const targets = [
      { mobile: doctorMobile, link: `${base}/doctor/requests` },
      { mobile: branch?.phone ?? null, link: `${base}/ops/requests` },
    ];
    for (const t of targets) {
      const mobile = t.mobile ? normalizeMobile(t.mobile) : '';
      if (!mobile) continue;
      await sendPatientMessage({ mobile, kind: 'staff_alert', language: 'en', bookingId: holdId, params: { text: `${summary} ${t.link}` } });
    }
  } catch (error) {
    console.error(`[approval] staff alert for ${holdId} failed:`, error);
  }
}
