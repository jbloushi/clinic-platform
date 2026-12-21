-- Allergy status: removed-as-error flag, and 'confirmed no known allergies'.
-- AlterTable
ALTER TABLE `EmrAllergy` ADD COLUMN `active` BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE `EmrPatient` ADD COLUMN `allergiesConfirmedAt` DATETIME(3) NULL;

