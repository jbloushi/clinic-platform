-- Cross-branch travel buffer (added to schema.prisma in b6d0c8e without a migration).
-- Global default on AssignmentSettings, plus an optional per-doctor override.

-- AlterTable
ALTER TABLE `AssignmentSettings` ADD COLUMN `crossBranchBufferMinutes` INTEGER NOT NULL DEFAULT 45;

-- CreateTable
CREATE TABLE `PractitionerTravelBuffer` (
    `specialistOpenemrUuid` VARCHAR(191) NOT NULL,
    `bufferMinutes` INTEGER NOT NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`specialistOpenemrUuid`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
