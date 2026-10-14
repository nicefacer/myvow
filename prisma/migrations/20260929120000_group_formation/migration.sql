-- CreateEnum
CREATE TYPE "GroupMode" AS ENUM ('ONLINE', 'OFFLINE', 'BOTH');

-- CreateEnum
CREATE TYPE "GroupApplicationStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- NOTE: the diff generator also emitted `DROP INDEX "sermon_chunks_embedding_idx"`
-- here. That is the pgvector index for sermon search; schema.prisma cannot
-- express it, so every diff wrongly proposes dropping it. Intentionally
-- removed -- see docs/superpowers memory prisma-migrate-workflow.md.

-- AlterTable
ALTER TABLE "groups" ADD COLUMN     "contactInfo" TEXT,
ADD COLUMN     "meetingSchedule" TEXT,
ADD COLUMN     "mode" "GroupMode",
ADD COLUMN     "programActivities" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "state" TEXT,
ADD COLUMN     "zip" TEXT;

-- CreateTable
CREATE TABLE "group_applications" (
    "id" TEXT NOT NULL,
    "applicantUserId" TEXT NOT NULL,
    "groupName" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "addressLine" TEXT,
    "zip" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "mode" "GroupMode" NOT NULL,
    "meetingSchedule" TEXT NOT NULL,
    "meetingTimezone" TEXT,
    "attestedMemberCount" INTEGER NOT NULL,
    "attestationAccepted" BOOLEAN NOT NULL,
    "programActivities" TEXT[],
    "status" "GroupApplicationStatus" NOT NULL DEFAULT 'PENDING',
    "reviewedByUserId" TEXT,
    "reviewNote" TEXT,
    "createdGroupId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "group_applications_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "group_applications_attestedMemberCount_check" CHECK ("attestedMemberCount" >= 5)
);

-- CreateIndex
CREATE INDEX "group_applications_status_createdAt_idx" ON "group_applications"("status", "createdAt");

-- CreateIndex
CREATE INDEX "group_applications_applicantUserId_idx" ON "group_applications"("applicantUserId");

-- AddForeignKey
ALTER TABLE "group_applications" ADD CONSTRAINT "group_applications_applicantUserId_fkey" FOREIGN KEY ("applicantUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "group_applications" ADD CONSTRAINT "group_applications_reviewedByUserId_fkey" FOREIGN KEY ("reviewedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

