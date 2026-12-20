-- Signed-visit addenda and the chart access log.
-- CreateTable
CREATE TABLE `EmrEncounterAddendum` (
    `id` VARCHAR(191) NOT NULL,
    `encounterId` VARCHAR(191) NOT NULL,
    `authorId` VARCHAR(191) NOT NULL,
    `authorName` VARCHAR(191) NOT NULL,
    `text` TEXT NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `EmrEncounterAddendum_encounterId_createdAt_idx`(`encounterId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ChartAccessLog` (
    `id` VARCHAR(191) NOT NULL,
    `staffId` VARCHAR(191) NOT NULL,
    `staffName` VARCHAR(191) NOT NULL,
    `role` VARCHAR(20) NOT NULL,
    `patientId` VARCHAR(191) NOT NULL,
    `action` VARCHAR(30) NOT NULL,
    `detail` VARCHAR(255) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `ChartAccessLog_patientId_createdAt_idx`(`patientId`, `createdAt`),
    INDEX `ChartAccessLog_staffId_createdAt_idx`(`staffId`, `createdAt`),
    INDEX `ChartAccessLog_createdAt_idx`(`createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `EmrEncounterAddendum` ADD CONSTRAINT `EmrEncounterAddendum_encounterId_fkey` FOREIGN KEY (`encounterId`) REFERENCES `EmrEncounter`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

