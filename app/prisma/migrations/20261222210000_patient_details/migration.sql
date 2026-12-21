-- Patient details staff can edit: nationality, emergency contact, insurance note.
-- AlterTable
ALTER TABLE `EmrPatient` ADD COLUMN `emergencyContactName` VARCHAR(191) NULL,
    ADD COLUMN `emergencyContactPhone` VARCHAR(191) NULL,
    ADD COLUMN `insuranceNote` VARCHAR(191) NULL,
    ADD COLUMN `nationality` VARCHAR(191) NULL;

