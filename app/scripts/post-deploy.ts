/**
 * Run after `prisma db push` on a database that was NOT built from migrations
 * (the aaPanel VPS). `db push` creates tables and columns but not the data rows
 * the migrations also inserted, so this fills those in. Safe to run repeatedly.
 *
 *   npm run post-deploy
 */
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  // 1. The clinic-wide booking policy (the agreed Kuwait defaults). Existing
  //    edits made in /ops/booking-policies are never overwritten.
  const existing = await prisma.bookingPolicy.findFirst({ where: { scope: 'CLINIC' } });
  if (!existing) {
    await prisma.bookingPolicy.create({
      data: {
        id: 'clinic-default',
        scope: 'CLINIC',
        scopeId: null,
        active: true,
        minLeadMinutes: 120,
        maxAdvanceDays: 60,
        paymentRequired: true,
        allowPayAtClinic: false,
        paymentDeadlineMinutes: 120,
        paymentDeadlineBeforeVisitMinutes: 60,
        paymentReminderMinutes: [30, 90],
        cancelCutoffHours: 24,
        rescheduleCutoffHours: 24,
        maxReschedules: 2,
        refundOnTimePercent: 100,
        refundLatePercent: 0,
        appointmentReminderHours: 24,
        updatedBy: 'system:post-deploy',
      },
    });
    console.log('Created the clinic default booking policy.');
  } else {
    console.log('Clinic booking policy already present — left as is.');
  }

  // 2. Payments that succeeded before `paidAt` existed.
  const fixed = await prisma.$executeRaw`UPDATE \`Payment\` SET \`paidAt\` = \`createdAt\` WHERE \`status\` = 'succeeded' AND \`paidAt\` IS NULL`;
  if (fixed) console.log(`Set paidAt on ${fixed} earlier payment(s).`);

  console.log('post-deploy done.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
