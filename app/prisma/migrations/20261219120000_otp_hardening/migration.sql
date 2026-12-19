-- OTP hardening: count wrong guesses per code and record the requester IP for
-- throttling. Existing rows keep working (attempts defaults to 0); any code
-- issued before this migration was stored in plain text and will simply fail
-- the hashed comparison, so patients request a fresh one.

-- AlterTable
ALTER TABLE `OtpCode` ADD COLUMN `attempts` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `requestIp` VARCHAR(191) NULL;

-- CreateIndex
CREATE INDEX `OtpCode_requestIp_createdAt_idx` ON `OtpCode`(`requestIp`, `createdAt`);
