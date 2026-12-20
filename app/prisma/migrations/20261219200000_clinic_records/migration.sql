-- Clinic records tables (DATA_PROVIDER=database): patients, doctors, appointments, visits and the clinical record.
-- CreateTable
CREATE TABLE `EmrFacility` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(191) NOT NULL,
    `address` VARCHAR(191) NULL,
    `phone` VARCHAR(191) NULL,
    `active` BOOLEAN NOT NULL DEFAULT true,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `EmrPractitioner` (
    `id` VARCHAR(191) NOT NULL,
    `firstName` VARCHAR(191) NOT NULL,
    `lastName` VARCHAR(191) NOT NULL,
    `title` VARCHAR(191) NOT NULL DEFAULT 'Dr.',
    `specialty` VARCHAR(191) NOT NULL DEFAULT '',
    `role` VARCHAR(30) NOT NULL DEFAULT 'doctor',
    `bio` TEXT NULL,
    `photoUrl` VARCHAR(191) NULL,
    `npi` VARCHAR(191) NULL,
    `email` VARCHAR(191) NULL,
    `active` BOOLEAN NOT NULL DEFAULT true,
    `facilityId` INTEGER NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `EmrPractitioner_active_idx`(`active`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `EmrPatient` (
    `id` VARCHAR(191) NOT NULL,
    `mrn` INTEGER NOT NULL,
    `firstName` VARCHAR(191) NOT NULL,
    `lastName` VARCHAR(191) NOT NULL,
    `mobile` VARCHAR(191) NOT NULL DEFAULT '',
    `email` VARCHAR(191) NULL,
    `dateOfBirth` DATE NULL,
    `sex` VARCHAR(10) NOT NULL DEFAULT 'unknown',
    `address` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `EmrPatient_mrn_key`(`mrn`),
    INDEX `EmrPatient_lastName_firstName_idx`(`lastName`, `firstName`),
    INDEX `EmrPatient_mobile_idx`(`mobile`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `EmrAppointment` (
    `id` VARCHAR(191) NOT NULL,
    `patientId` VARCHAR(191) NOT NULL,
    `practitionerId` VARCHAR(191) NOT NULL,
    `facilityId` INTEGER NULL,
    `startAt` DATETIME(3) NOT NULL,
    `endAt` DATETIME(3) NOT NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'confirmed',
    `reason` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `EmrAppointment_practitionerId_startAt_idx`(`practitionerId`, `startAt`),
    INDEX `EmrAppointment_patientId_startAt_idx`(`patientId`, `startAt`),
    INDEX `EmrAppointment_startAt_idx`(`startAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `EmrEncounter` (
    `id` VARCHAR(191) NOT NULL,
    `patientId` VARCHAR(191) NOT NULL,
    `practitionerId` VARCHAR(191) NOT NULL,
    `appointmentId` VARCHAR(191) NULL,
    `occurredAt` DATETIME(3) NOT NULL,
    `reason` TEXT NULL,
    `note` TEXT NULL,
    `signedAt` DATETIME(3) NULL,
    `signedBy` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `EmrEncounter_patientId_occurredAt_idx`(`patientId`, `occurredAt`),
    INDEX `EmrEncounter_appointmentId_idx`(`appointmentId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `EmrProblem` (
    `id` VARCHAR(191) NOT NULL,
    `patientId` VARCHAR(191) NOT NULL,
    `code` VARCHAR(191) NULL,
    `label` VARCHAR(191) NOT NULL,
    `onsetDate` DATE NULL,
    `active` BOOLEAN NOT NULL DEFAULT true,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `EmrProblem_patientId_idx`(`patientId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `EmrAllergy` (
    `id` VARCHAR(191) NOT NULL,
    `patientId` VARCHAR(191) NOT NULL,
    `substance` VARCHAR(191) NOT NULL,
    `reaction` VARCHAR(191) NULL,
    `severity` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `EmrAllergy_patientId_idx`(`patientId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `EmrMedication` (
    `id` VARCHAR(191) NOT NULL,
    `patientId` VARCHAR(191) NOT NULL,
    `encounterId` VARCHAR(191) NULL,
    `name` VARCHAR(191) NOT NULL,
    `dosage` VARCHAR(191) NULL,
    `startDate` DATE NULL,
    `active` BOOLEAN NOT NULL DEFAULT true,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `EmrMedication_patientId_idx`(`patientId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `EmrVital` (
    `id` VARCHAR(191) NOT NULL,
    `patientId` VARCHAR(191) NOT NULL,
    `takenAt` DATETIME(3) NOT NULL,
    `systolic` INTEGER NULL,
    `diastolic` INTEGER NULL,
    `pulse` INTEGER NULL,
    `temperatureC` DOUBLE NULL,
    `heightCm` DOUBLE NULL,
    `weightKg` DOUBLE NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `EmrVital_patientId_takenAt_idx`(`patientId`, `takenAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `EmrDocument` (
    `id` VARCHAR(191) NOT NULL,
    `patientId` VARCHAR(191) NOT NULL,
    `title` VARCHAR(191) NOT NULL,
    `category` VARCHAR(191) NOT NULL DEFAULT 'Document',
    `storagePath` VARCHAR(191) NULL,
    `mimeType` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `EmrDocument_patientId_createdAt_idx`(`patientId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `EmrPractitioner` ADD CONSTRAINT `EmrPractitioner_facilityId_fkey` FOREIGN KEY (`facilityId`) REFERENCES `EmrFacility`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `EmrAppointment` ADD CONSTRAINT `EmrAppointment_patientId_fkey` FOREIGN KEY (`patientId`) REFERENCES `EmrPatient`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `EmrAppointment` ADD CONSTRAINT `EmrAppointment_practitionerId_fkey` FOREIGN KEY (`practitionerId`) REFERENCES `EmrPractitioner`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `EmrAppointment` ADD CONSTRAINT `EmrAppointment_facilityId_fkey` FOREIGN KEY (`facilityId`) REFERENCES `EmrFacility`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `EmrEncounter` ADD CONSTRAINT `EmrEncounter_patientId_fkey` FOREIGN KEY (`patientId`) REFERENCES `EmrPatient`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `EmrEncounter` ADD CONSTRAINT `EmrEncounter_practitionerId_fkey` FOREIGN KEY (`practitionerId`) REFERENCES `EmrPractitioner`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `EmrEncounter` ADD CONSTRAINT `EmrEncounter_appointmentId_fkey` FOREIGN KEY (`appointmentId`) REFERENCES `EmrAppointment`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `EmrProblem` ADD CONSTRAINT `EmrProblem_patientId_fkey` FOREIGN KEY (`patientId`) REFERENCES `EmrPatient`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `EmrAllergy` ADD CONSTRAINT `EmrAllergy_patientId_fkey` FOREIGN KEY (`patientId`) REFERENCES `EmrPatient`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `EmrMedication` ADD CONSTRAINT `EmrMedication_patientId_fkey` FOREIGN KEY (`patientId`) REFERENCES `EmrPatient`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `EmrMedication` ADD CONSTRAINT `EmrMedication_encounterId_fkey` FOREIGN KEY (`encounterId`) REFERENCES `EmrEncounter`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `EmrVital` ADD CONSTRAINT `EmrVital_patientId_fkey` FOREIGN KEY (`patientId`) REFERENCES `EmrPatient`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `EmrDocument` ADD CONSTRAINT `EmrDocument_patientId_fkey` FOREIGN KEY (`patientId`) REFERENCES `EmrPatient`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

