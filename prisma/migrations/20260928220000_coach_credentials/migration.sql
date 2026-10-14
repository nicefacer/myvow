-- My Trainings: coach-uploaded certifications and awards (CoachCredential).
-- Self-reported; verified is admin-set. See
-- docs/superpowers/specs/2026-09-28-coach-my-trainings-design.md.

-- CreateEnum
CREATE TYPE "CoachCredentialKind" AS ENUM ('CERTIFICATION', 'AWARD');

-- CreateTable
CREATE TABLE "coach_credentials" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "kind" "CoachCredentialKind" NOT NULL,
    "title" TEXT NOT NULL,
    "issuer" TEXT,
    "issuedOn" TIMESTAMP(3),
    "expiresOn" TIMESTAMP(3),
    "referenceId" TEXT,
    "description" TEXT,
    "mediaObjectId" UUID,
    "verified" BOOLEAN NOT NULL DEFAULT false,
    "isPublished" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "coach_credentials_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "coach_credentials_profileId_sortOrder_idx" ON "coach_credentials"("profileId", "sortOrder");

-- AddForeignKey
ALTER TABLE "coach_credentials" ADD CONSTRAINT "coach_credentials_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "coach_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coach_credentials" ADD CONSTRAINT "coach_credentials_mediaObjectId_fkey" FOREIGN KEY ("mediaObjectId") REFERENCES "media_objects"("id") ON DELETE SET NULL ON UPDATE CASCADE;