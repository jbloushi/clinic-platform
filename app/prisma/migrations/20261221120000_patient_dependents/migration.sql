-- Family members a patient books for from their own account, and which visit is for whom.
-- AlterTable
ALTER TABLE `BookingHold` ADD COLUMN `dependentId` VARCHAR(191) NULL;

-- CreateTable
CREATE TABLE `PatientDependent` (
    `id` VARCHAR(191) NOT NULL,
    `ownerId` VARCHAR(191) NOT NULL,
    `firstName` VARCHAR(191) NOT NULL,
    `lastName` VARCHAR(191) NOT NULL,
    `openemrPatientUuid` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `PatientDependent_openemrPatientUuid_key`(`openemrPatientUuid`),
    INDEX `PatientDependent_ownerId_idx`(`ownerId`),
    UNIQUE INDEX `PatientDependent_ownerId_firstName_lastName_key`(`ownerId`, `firstName`, `lastName`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `BookingHold_dependentId_idx` ON `BookingHold`(`dependentId`);

