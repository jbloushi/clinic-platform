-- What a clinician ordered when signing a visit (labs, imaging, follow-ups, prescriptions).
-- CreateTable
CREATE TABLE `ChartOrder` (
    `id` VARCHAR(191) NOT NULL,
    `patientId` VARCHAR(191) NOT NULL,
    `encounterId` VARCHAR(191) NULL,
    `appointmentId` VARCHAR(191) NULL,
    `type` VARCHAR(20) NOT NULL,
    `text` TEXT NOT NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'ordered',
    `orderedBy` VARCHAR(191) NOT NULL,
    `orderedByName` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `ChartOrder_patientId_createdAt_idx`(`patientId`, `createdAt`),
    INDEX `ChartOrder_type_status_createdAt_idx`(`type`, `status`, `createdAt`),
    INDEX `ChartOrder_orderedBy_createdAt_idx`(`orderedBy`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

