-- Settlement details for payments: when paid, and refunds (full or partial).
ALTER TABLE `Payment` ADD COLUMN `paidAt` DATETIME(3) NULL,
    ADD COLUMN `refundedMinor` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `refundedAt` DATETIME(3) NULL;

-- Payments already marked succeeded were paid when created.
UPDATE `Payment` SET `paidAt` = `createdAt` WHERE `status` = 'succeeded';

CREATE INDEX `Payment_bookingHoldId_idx` ON `Payment`(`bookingHoldId`);
