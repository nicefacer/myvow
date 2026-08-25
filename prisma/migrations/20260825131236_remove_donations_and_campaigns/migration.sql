-- AlterEnum
BEGIN;
CREATE TYPE "Role_new" AS ENUM ('SUPER_ADMIN', 'ADMIN', 'STAFF', 'VOLUNTEER', 'MEMBER', 'GUEST');
ALTER TABLE "User" ALTER COLUMN "role" DROP DEFAULT;
ALTER TABLE "User" ALTER COLUMN "role" TYPE "Role_new" USING ("role"::text::"Role_new");
ALTER TYPE "Role" RENAME TO "Role_old";
ALTER TYPE "Role_new" RENAME TO "Role";
DROP TYPE "Role_old";
ALTER TABLE "User" ALTER COLUMN "role" SET DEFAULT 'MEMBER';
COMMIT;

-- DropForeignKey
ALTER TABLE "donations" DROP CONSTRAINT "donations_campaignId_fkey";

-- DropForeignKey
ALTER TABLE "donations" DROP CONSTRAINT "donations_donorId_fkey";

-- DropForeignKey
ALTER TABLE "donor_interactions" DROP CONSTRAINT "donor_interactions_donorId_fkey";

-- DropForeignKey
ALTER TABLE "donors" DROP CONSTRAINT "donors_userId_fkey";

-- DropForeignKey
ALTER TABLE "pledges" DROP CONSTRAINT "pledges_donorId_fkey";

-- AlterTable
ALTER TABLE "products" DROP COLUMN "isDonationItem";

-- DropTable
DROP TABLE "campaigns";

-- DropTable
DROP TABLE "donations";

-- DropTable
DROP TABLE "donor_interactions";

-- DropTable
DROP TABLE "donors";

-- DropTable
DROP TABLE "pledges";

-- DropEnum
DROP TYPE "DonationType";

-- DropEnum
DROP TYPE "DonorType";

-- DropEnum
DROP TYPE "GivingCapacity";

