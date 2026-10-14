-- AlterTable
ALTER TABLE "coach_forums" ADD COLUMN     "allowComments" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "brandColor" TEXT,
ADD COLUMN     "contactEmail" TEXT,
ADD COLUMN     "contactUrl" TEXT,
ADD COLUMN     "isActive" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "logoMediaId" TEXT,
ADD COLUMN     "membersCanPost" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "showMemberCount" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "slogan" TEXT;
