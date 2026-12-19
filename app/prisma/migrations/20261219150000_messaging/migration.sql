-- Messaging through Chatwoot: patient language, department → Chatwoot team,
-- and a log of every outbound patient message.

-- AlterTable
ALTER TABLE `PatientIdentity` ADD COLUMN `preferredLanguage` VARCHAR(5) NULL;

-- AlterTable
ALTER TABLE `Department` ADD COLUMN `chatwootTeamId` INTEGER NULL;

-- CreateTable
CREATE TABLE `OutboundMessage` (
    `id` VARCHAR(191) NOT NULL,
    `mobile` VARCHAR(191) NOT NULL,
    `kind` VARCHAR(40) NOT NULL,
    `language` VARCHAR(5) NOT NULL,
    `body` TEXT NOT NULL,
    `transport` VARCHAR(20) NOT NULL,
    `status` VARCHAR(20) NOT NULL,
    `error` TEXT NULL,
    `bookingId` VARCHAR(191) NULL,
    `chatwootConversationId` INTEGER NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `OutboundMessage_mobile_createdAt_idx`(`mobile`, `createdAt`),
    INDEX `OutboundMessage_createdAt_idx`(`createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
