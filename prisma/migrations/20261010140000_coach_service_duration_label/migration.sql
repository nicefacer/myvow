-- AlterTable
ALTER TABLE "coach_services" ADD COLUMN     "durationLabel" TEXT,
ADD COLUMN     "isListed" BOOLEAN NOT NULL DEFAULT true;

