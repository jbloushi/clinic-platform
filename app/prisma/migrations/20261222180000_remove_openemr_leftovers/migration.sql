-- Removes what the OpenEMR integration left in the database. Safe to run more than once.
-- Run by scripts/deploy-vps.sh before `prisma db push` (which refuses to drop tables with rows),
-- and mirrored in migrations/20261222180000_remove_openemr_leftovers for databases built by `migrate deploy`.
--
-- These held OpenEMR appointment-category and specialty references that nothing reads any more.
DROP TABLE IF EXISTS `ServiceOpenemrMapping`;
DROP TABLE IF EXISTS `DepartmentOpenemrMapping`;
ALTER TABLE `BookingHold` DROP COLUMN IF EXISTS `openemrCategoryIdSnapshot`;
