-- A calendar entry belongs to a booking; deleting the booking removes it.
ALTER TABLE `CalendarEvent` ADD CONSTRAINT `CalendarEvent_bookingId_fkey` FOREIGN KEY (`bookingId`) REFERENCES `BookingHold`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
