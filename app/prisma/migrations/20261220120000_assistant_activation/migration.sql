-- Which WhatsApp conversations have switched the assistant on (when an activation phrase is configured).
-- CreateTable
CREATE TABLE `AssistantActivation` (
    `key` VARCHAR(191) NOT NULL,
    `activeUntil` DATETIME(3) NOT NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`key`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
