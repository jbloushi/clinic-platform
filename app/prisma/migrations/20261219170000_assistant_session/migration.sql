-- WhatsApp booking assistant: per-conversation state and transcript.
CREATE TABLE `AssistantSession` (
    `id` VARCHAR(191) NOT NULL,
    `key` VARCHAR(191) NOT NULL,
    `mobile` VARCHAR(191) NOT NULL,
    `chatwootConversationId` INTEGER NULL,
    `language` VARCHAR(5) NOT NULL DEFAULT 'ar',
    `stage` VARCHAR(30) NOT NULL DEFAULT 'idle',
    `state` JSON NOT NULL,
    `history` JSON NOT NULL,
    `handedOver` BOOLEAN NOT NULL DEFAULT false,
    `handedOverAt` DATETIME(3) NULL,
    `lastMessageId` INTEGER NULL,
    `unknownStreak` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `AssistantSession_key_key`(`key`),
    INDEX `AssistantSession_mobile_idx`(`mobile`),
    INDEX `AssistantSession_updatedAt_idx`(`updatedAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
