import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { env } from '@/lib/env';
import { getDataProvider } from '@/lib/data';
import { notifyAppointmentReminder } from '@/lib/notify';
import { isWhatsAppConfigured } from '@/lib/whatsapp';
import { formatClinicWhen } from '@/lib/clinic-time';
import { policyForHold } from '@/lib/booking/policy';

export const dynamic = 'force-dynamic';

/** Longest reminder lead the editor allows (7 days) plus slack. */
const LOOKAHEAD_HOURS = 7 * 24 + 1;
/** A run that missed its slot still sends reminders this late, then gives up. */
const CATCH_UP_HOURS = 3;

/**
 * Send appointment reminders per booking policy (`appointmentReminderHours`,
 * default 24h before; 0 disables it for that branch/department/service).
 *
 * Meant to run every 10–60 minutes. Each booking is reminded once: a
 * `REMINDER_SENT` entry on its timeline is the dedupe key, so a double run or a
 * schedule change can't repeat the message.
 */
export async function POST(req: NextRequest) {
  if (!env.CRON_SECRET) {
    return NextResponse.json({ error: 'cron_not_configured' }, { status: 503 });
  }
  const provided = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (provided !== env.CRON_SECRET) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  if (!isWhatsAppConfigured()) {
    return NextResponse.json({ ok: true, skipped: 'messaging_not_configured' });
  }

  const now = Date.now();
  const upcoming = await prisma.bookingHold.findMany({
    where: {
      status: 'confirmed',
      startAt: { gt: new Date(now), lt: new Date(now + LOOKAHEAD_HOURS * 3_600_000) },
      changes: { none: { type: 'REMINDER_SENT' } },
    },
    take: 500,
  });

  const dp = getDataProvider();
  let reminded = 0;

  for (const booking of upcoming) {
    const policy = await policyForHold(booking);
    if (policy.appointmentReminderHours <= 0) continue;
    const dueAt = booking.startAt.getTime() - policy.appointmentReminderHours * 3_600_000;
    if (dueAt > now || dueAt < now - CATCH_UP_HOURS * 3_600_000) continue;

    const identity = booking.patientIdentityId
      ? await prisma.patientIdentity.findUnique({ where: { id: booking.patientIdentityId } })
      : null;
    // Walk-ins booked straight into OpenEMR have no platform identity, so there
    // is no number to reach — reception handles those.
    if (!identity?.mobile) continue;

    // Claim before sending so a concurrent run can't send it too.
    await prisma.bookingChange.create({
      data: { bookingId: booking.id, type: 'REMINDER_SENT', changedById: 'system:cron', newData: { hoursBefore: policy.appointmentReminderHours } },
    });

    const doctor = await dp.getPractitionerById(booking.practitionerOpenemrId).catch(() => null);
    notifyAppointmentReminder({
      mobile: identity.mobile,
      patientName: [identity.firstName, identity.lastName].filter(Boolean).join(' ') || 'there',
      doctorName: doctor
        ? `${doctor.title} ${doctor.firstName} ${doctor.lastName}`.trim()
        : booking.practitionerNameSnapshot ?? 'your specialist',
      when: formatClinicWhen(booking.startAt),
      branchName: booking.branchNameSnapshot ?? 'the clinic',
    });
    reminded += 1;
  }

  return NextResponse.json({ ok: true, reminded });
}
