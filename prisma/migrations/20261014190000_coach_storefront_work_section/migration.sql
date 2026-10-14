-- Coach storefront: a "current and completed work" section.
--
-- The brief asks the Fiverr-style front store to show "her current works and
-- what she have completed". That is counts only -- in progress, completed,
-- clients served -- derived from bookings at render time, never a client's
-- name, so this adds one enum value and no columns.
--
-- AlterEnum
ALTER TYPE "CoachStorefrontSectionKind" ADD VALUE 'WORK';
