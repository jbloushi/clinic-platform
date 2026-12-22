-- Booking approvals: per-service switch, approval state on the hold, policy fields, doctor mobile for alerts.
-- AlterTable
ALTER TABLE `BookingHold` ADD COLUMN `approvalDeadlineAt` DATETIME(3) NULL,
    ADD COLUMN `approvalDecidedAt` DATETIME(3) NULL,
    ADD COLUMN `approvalDecidedBy` VARCHAR(191) NULL,
    ADD COLUMN `approvalNote` VARCHAR(300) NULL,
    ADD COLUMN `approvalRequestedAt` DATETIME(3) NULL,
    ADD COLUMN `approvalState` VARCHAR(20) NULL;

-- AlterTable
ALTER TABLE `BookingPolicy` ADD COLUMN `approvalEndOfDay` BOOLEAN NULL,
    ADD COLUMN `approvalHours` INTEGER NULL;

-- AlterTable
ALTER TABLE `EmrPractitioner` ADD COLUMN `mobile` VARCHAR(191) NULL;

-- AlterTable
ALTER TABLE `Service` ADD COLUMN `requiresApproval` BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX `BookingHold_status_approvalDeadlineAt_idx` ON `BookingHold`(`status`, `approvalDeadlineAt`);

