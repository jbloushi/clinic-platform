-- Document file details and the patient-merge marker.
-- AlterTable
ALTER TABLE `EmrDocument` ADD COLUMN `originalName` VARCHAR(191) NULL,
    ADD COLUMN `sha256` VARCHAR(64) NULL,
    ADD COLUMN `sizeBytes` INTEGER NULL,
    ADD COLUMN `uploadedBy` VARCHAR(191) NULL;

-- AlterTable
ALTER TABLE `EmrPatient` ADD COLUMN `mergedIntoId` VARCHAR(191) NULL;

