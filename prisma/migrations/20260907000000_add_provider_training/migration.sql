-- Provider training.
--
-- Reuses the course machinery behind an audience discriminator rather than
-- duplicating six models. couplePriceCents becomes nullable because a
-- PROVIDER course has no couple tier.
--
-- The accreditation columns are what src/lib/training/credential.ts reads to
-- decide whether a completion may be called continuing education. Both must
-- be present; a body without a provider number is an aspiration, not an
-- accreditation.
--
-- counselor_training_records snapshots that state at completion, so gaining
-- accreditation later does not retroactively accredit past completions.
--
-- training_subscriptions carries its ROSCA consent evidence inline: recurring
-- billing makes this a negative-option sale, and the obligation is to prove
-- what THIS subscriber saw.
-- CreateEnum
CREATE TYPE "CourseAudience" AS ENUM ('CLIENT', 'PROVIDER');

-- CreateEnum
CREATE TYPE "CredentialLabel" AS ENUM ('TRAINING', 'CONTINUING_EDUCATION');

-- CreateEnum
CREATE TYPE "TrainingSubscriptionStatus" AS ENUM ('ACTIVE', 'CANCELED', 'PAST_DUE');

-- AlterTable
ALTER TABLE "courses" ADD COLUMN     "accreditationProviderNumber" VARCHAR(60),
ADD COLUMN     "accreditingBody" VARCHAR(120),
ADD COLUMN     "audience" "CourseAudience" NOT NULL DEFAULT 'CLIENT',
ADD COLUMN     "contactHours" DECIMAL(4,2),
ADD COLUMN     "validityMonths" INTEGER,
ALTER COLUMN "couplePriceCents" DROP NOT NULL;

-- CreateTable
CREATE TABLE "counselor_training_records" (
    "id" UUID NOT NULL,
    "counselorId" UUID NOT NULL,
    "courseId" UUID NOT NULL,
    "enrollmentId" UUID NOT NULL,
    "certificateId" UUID,
    "completedAt" TIMESTAMPTZ(6) NOT NULL,
    "expiresAt" TIMESTAMPTZ(6),
    "contactHoursAtCompletion" DECIMAL(4,2),
    "accreditingBodyAtCompletion" VARCHAR(120),
    "accreditationNumberAtCompletion" VARCHAR(60),
    "credentialLabelAtCompletion" "CredentialLabel" NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "counselor_training_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "training_subscriptions" (
    "id" UUID NOT NULL,
    "counselorId" UUID NOT NULL,
    "annualPriceCents" INTEGER NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "stripeSubscriptionId" VARCHAR(100) NOT NULL,
    "status" "TrainingSubscriptionStatus" NOT NULL DEFAULT 'ACTIVE',
    "currentPeriodStart" TIMESTAMPTZ(6),
    "currentPeriodEnd" TIMESTAMPTZ(6),
    "canceledAt" TIMESTAMPTZ(6),
    "cancelEffectiveAt" TIMESTAMPTZ(6),
    "consentTermsText" TEXT NOT NULL,
    "consentTermsHash" VARCHAR(64) NOT NULL,
    "consentedAt" TIMESTAMPTZ(6) NOT NULL,
    "consentIpAddress" VARCHAR(45),
    "consentUserAgent" VARCHAR(300),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "training_subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "counselor_training_records_enrollmentId_key" ON "counselor_training_records"("enrollmentId");

-- CreateIndex
CREATE INDEX "counselor_training_records_counselorId_expiresAt_idx" ON "counselor_training_records"("counselorId", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "training_subscriptions_stripeSubscriptionId_key" ON "training_subscriptions"("stripeSubscriptionId");

-- CreateIndex
CREATE INDEX "training_subscriptions_counselorId_status_idx" ON "training_subscriptions"("counselorId", "status");

-- CreateIndex
CREATE INDEX "courses_isPublished_audience_idx" ON "courses"("isPublished", "audience");

-- AddForeignKey
ALTER TABLE "counselor_training_records" ADD CONSTRAINT "counselor_training_records_counselorId_fkey" FOREIGN KEY ("counselorId") REFERENCES "counselors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "counselor_training_records" ADD CONSTRAINT "counselor_training_records_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "training_subscriptions" ADD CONSTRAINT "training_subscriptions_counselorId_fkey" FOREIGN KEY ("counselorId") REFERENCES "counselors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

