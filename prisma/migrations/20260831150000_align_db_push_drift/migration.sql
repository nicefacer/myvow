-- Remaining schema drift from `prisma db push`: enum values and columns that
-- exist in the live database and in schema.prisma but in no migration.
--
-- Placed after 20260831140000 because some of it touches columns that earlier
-- migrations create. Like the baseline, it is registered with
-- `prisma migrate resolve --applied` on databases that already match, so it
-- only ever does work on a fresh rebuild.
--
-- The subjectId DROP DEFAULT is deliberate and safe: schema.prisma declares
-- @default(uuid()), which Prisma generates client-side, so the database-level
-- gen_random_uuid() default added during the identity backfill is redundant.

-- AlterEnum
ALTER TYPE "EventStatus" ADD VALUE 'PENDING_APPROVAL';

-- AlterEnum
ALTER TYPE "PostStatus" ADD VALUE 'PENDING_APPROVAL';

-- AlterEnum
ALTER TYPE "ProductStatus" ADD VALUE 'PENDING_APPROVAL';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "isFirstLogin" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "status" TEXT NOT NULL DEFAULT 'ACTIVE',
ADD COLUMN     "tempPassword" TEXT,
ALTER COLUMN "subjectId" DROP DEFAULT;

