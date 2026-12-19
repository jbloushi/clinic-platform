-- Configurable booking policies: one CLINIC default row plus optional
-- BRANCH / DEPARTMENT / SERVICE overrides whose NULL fields inherit.

-- CreateTable
CREATE TABLE `BookingPolicy` (
    `id` VARCHAR(191) NOT NULL,
    `scope` ENUM('CLINIC', 'BRANCH', 'DEPARTMENT', 'SERVICE') NOT NULL,
    `scopeId` VARCHAR(191) NULL,
    `active` BOOLEAN NOT NULL DEFAULT true,
    `note` TEXT NULL,
    `minLeadMinutes` INTEGER NULL,
    `maxAdvanceDays` INTEGER NULL,
    `paymentRequired` BOOLEAN NULL,
    `allowPayAtClinic` BOOLEAN NULL,
    `paymentDeadlineMinutes` INTEGER NULL,
    `paymentDeadlineBeforeVisitMinutes` INTEGER NULL,
    `paymentReminderMinutes` JSON NULL,
    `cancelCutoffHours` INTEGER NULL,
    `rescheduleCutoffHours` INTEGER NULL,
    `maxReschedules` INTEGER NULL,
    `refundOnTimePercent` INTEGER NULL,
    `refundLatePercent` INTEGER NULL,
    `appointmentReminderHours` INTEGER NULL,
    `updatedBy` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `BookingPolicy_scope_scopeId_key`(`scope`, `scopeId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Clinic defaults agreed for the Kuwait prototype.
INSERT INTO `BookingPolicy` (
    `id`, `scope`, `scopeId`, `active`,
    `minLeadMinutes`, `maxAdvanceDays`, `paymentRequired`, `allowPayAtClinic`,
    `paymentDeadlineMinutes`, `paymentDeadlineBeforeVisitMinutes`, `paymentReminderMinutes`,
    `cancelCutoffHours`, `rescheduleCutoffHours`, `maxReschedules`,
    `refundOnTimePercent`, `refundLatePercent`, `appointmentReminderHours`,
    `updatedBy`, `updatedAt`
) VALUES (
    'clinic-default', 'CLINIC', NULL, true,
    120, 60, true, false,
    120, 60, '[30, 90]',
    24, 24, 2,
    100, 0, 24,
    'system:migration', CURRENT_TIMESTAMP(3)
);
