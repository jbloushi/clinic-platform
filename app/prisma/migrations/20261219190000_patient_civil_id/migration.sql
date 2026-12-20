-- Kuwait Civil ID on the patient identity: encrypted value, lookup hash, last four digits.
ALTER TABLE `PatientIdentity`
    ADD COLUMN `civilIdEnc` TEXT NULL,
    ADD COLUMN `civilIdHash` VARCHAR(64) NULL,
    ADD COLUMN `civilIdLast4` VARCHAR(4) NULL,
    ADD COLUMN `civilIdSetAt` DATETIME(3) NULL;

CREATE UNIQUE INDEX `PatientIdentity_civilIdHash_key` ON `PatientIdentity`(`civilIdHash`);
