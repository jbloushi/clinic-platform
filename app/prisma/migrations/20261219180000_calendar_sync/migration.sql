-- Doctor calendar sync (Google / iCloud / CalDAV): connections with encrypted
-- credentials, the calendar entry written per booking, and cached busy times.

CREATE TABLE `CalendarConnection` (
    `id` VARCHAR(191) NOT NULL,
    `specialistOpenemrUuid` VARCHAR(191) NOT NULL,
    `provider` VARCHAR(10) NOT NULL,
    `accountLabel` VARCHAR(191) NOT NULL,
    `calendarRef` TEXT NOT NULL,
    `calendarName` VARCHAR(191) NULL,
    `credentialsEnc` TEXT NOT NULL,
    `status` VARCHAR(10) NOT NULL DEFAULT 'active',
    `syncOutbound` BOOLEAN NOT NULL DEFAULT true,
    `syncInbound` BOOLEAN NOT NULL DEFAULT true,
    `lastSyncAt` DATETIME(3) NULL,
    `lastError` TEXT NULL,
    `connectedBy` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `CalendarConnection_specialistOpenemrUuid_status_idx`(`specialistOpenemrUuid`, `status`),
    UNIQUE INDEX `CalendarConn_doctor_provider_account_key`(`specialistOpenemrUuid`, `provider`, `accountLabel`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `CalendarEvent` (
    `id` VARCHAR(191) NOT NULL,
    `connectionId` VARCHAR(191) NOT NULL,
    `bookingId` VARCHAR(191) NOT NULL,
    `externalId` TEXT NOT NULL,
    `etag` TEXT NULL,
    `startAt` DATETIME(3) NOT NULL,
    `endAt` DATETIME(3) NOT NULL,
    `deletedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `CalendarEvent_bookingId_idx`(`bookingId`),
    UNIQUE INDEX `CalendarEvent_connectionId_bookingId_key`(`connectionId`, `bookingId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `ExternalBusyBlock` (
    `id` VARCHAR(191) NOT NULL,
    `connectionId` VARCHAR(191) NOT NULL,
    `startAt` DATETIME(3) NOT NULL,
    `endAt` DATETIME(3) NOT NULL,

    INDEX `ExternalBusyBlock_connectionId_startAt_idx`(`connectionId`, `startAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `CalendarEvent` ADD CONSTRAINT `CalendarEvent_connectionId_fkey` FOREIGN KEY (`connectionId`) REFERENCES `CalendarConnection`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `ExternalBusyBlock` ADD CONSTRAINT `ExternalBusyBlock_connectionId_fkey` FOREIGN KEY (`connectionId`) REFERENCES `CalendarConnection`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
