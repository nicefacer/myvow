-- Slice 11: coach course publishing, enrolment, progress and sales
-- (docs/superpowers/specs/2026-09-28-phase-2-roadmap.md).
--
-- Releases are immutable approved copies students study; enrolments, progress
-- and sealed responses record a student's work; sales record purchases and the
-- deferred transfer of the coach's share. Written by hand in the shape
-- `prisma migrate diff` emits and applied to a scratch database rebuilt from
-- every earlier migration. CHECK constraints at the end are raw SQL.

-- CreateEnum
CREATE TYPE "CoachEnrollmentStatus" AS ENUM ('PENDING_PAYMENT', 'ACTIVE', 'REFUNDED', 'REVOKED');

-- CreateEnum
CREATE TYPE "CoachCourseSaleStatus" AS ENUM ('PENDING', 'PAID', 'TRANSFERRED', 'REFUNDED', 'EXPIRED');

-- AlterTable: a new course is listed once published unless the coach says
-- otherwise; PRIVATE (the Slice 9 default) left published courses unreachable.
ALTER TABLE "coach_courses" ALTER COLUMN "visibility" SET DEFAULT 'PUBLIC';

-- AlterTable
ALTER TABLE "coach_courses" ADD COLUMN     "liveReleaseId" UUID,
ADD COLUMN     "reviewNote" TEXT,
ADD COLUMN     "reviewedAt" TIMESTAMPTZ(6),
ADD COLUMN     "reviewedByUserId" TEXT;

-- CreateTable
CREATE TABLE "coach_course_releases" (
    "id" UUID NOT NULL,
    "courseId" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "activityCount" INTEGER NOT NULL,
    "approvedByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "coach_course_releases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coach_course_enrollments" (
    "id" UUID NOT NULL,
    "courseId" UUID NOT NULL,
    "userId" TEXT NOT NULL,
    "releaseId" UUID,
    "status" "CoachEnrollmentStatus" NOT NULL DEFAULT 'PENDING_PAYMENT',
    "enrolledAt" TIMESTAMPTZ(6),
    "completedAt" TIMESTAMPTZ(6),
    "lastActivityAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "coach_course_enrollments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coach_course_progress" (
    "id" UUID NOT NULL,
    "enrollmentId" UUID NOT NULL,
    "activityId" UUID NOT NULL,
    "scorePct" INTEGER,
    "passed" BOOLEAN,
    "completedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "coach_course_progress_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coach_course_responses" (
    "id" UUID NOT NULL,
    "enrollmentId" UUID NOT NULL,
    "activityId" UUID NOT NULL,
    "encryptedAnswers" BYTEA NOT NULL,
    "keyVersion" INTEGER NOT NULL DEFAULT 2,
    "sharedWithCoach" BOOLEAN NOT NULL DEFAULT false,
    "submittedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "coach_course_responses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coach_course_sales" (
    "id" UUID NOT NULL,
    "courseId" UUID NOT NULL,
    "enrollmentId" UUID NOT NULL,
    "buyerUserId" TEXT NOT NULL,
    "counselorId" UUID NOT NULL,
    "grossCents" INTEGER NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "platformFeeBps" INTEGER NOT NULL,
    "platformTakeCents" INTEGER NOT NULL,
    "processorFeeCents" INTEGER,
    "coachPayoutCents" INTEGER,
    "status" "CoachCourseSaleStatus" NOT NULL DEFAULT 'PENDING',
    "stripeCheckoutSessionId" VARCHAR(255),
    "stripePaymentIntentId" VARCHAR(255),
    "stripeTransferId" VARCHAR(255),
    "stripeRefundId" VARCHAR(255),
    "paidAt" TIMESTAMPTZ(6),
    "transferAfter" TIMESTAMPTZ(6),
    "transferredAt" TIMESTAMPTZ(6),
    "refundedAt" TIMESTAMPTZ(6),
    "lastTransferError" VARCHAR(300),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "coach_course_sales_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "coach_courses_liveReleaseId_key" ON "coach_courses"("liveReleaseId");

-- CreateIndex
CREATE UNIQUE INDEX "coach_course_releases_courseId_number_key" ON "coach_course_releases"("courseId", "number");

-- CreateIndex
CREATE INDEX "coach_course_enrollments_userId_status_idx" ON "coach_course_enrollments"("userId", "status");

-- CreateIndex
CREATE INDEX "coach_course_enrollments_courseId_status_idx" ON "coach_course_enrollments"("courseId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "coach_course_enrollments_courseId_userId_key" ON "coach_course_enrollments"("courseId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "coach_course_progress_enrollmentId_activityId_key" ON "coach_course_progress"("enrollmentId", "activityId");

-- CreateIndex
CREATE UNIQUE INDEX "coach_course_responses_enrollmentId_activityId_key" ON "coach_course_responses"("enrollmentId", "activityId");

-- CreateIndex
CREATE UNIQUE INDEX "coach_course_sales_stripeCheckoutSessionId_key" ON "coach_course_sales"("stripeCheckoutSessionId");

-- CreateIndex
CREATE UNIQUE INDEX "coach_course_sales_stripePaymentIntentId_key" ON "coach_course_sales"("stripePaymentIntentId");

-- CreateIndex
CREATE UNIQUE INDEX "coach_course_sales_stripeTransferId_key" ON "coach_course_sales"("stripeTransferId");

-- CreateIndex
CREATE UNIQUE INDEX "coach_course_sales_stripeRefundId_key" ON "coach_course_sales"("stripeRefundId");

-- CreateIndex
CREATE INDEX "coach_course_sales_status_transferAfter_idx" ON "coach_course_sales"("status", "transferAfter");

-- CreateIndex
CREATE INDEX "coach_course_sales_courseId_status_idx" ON "coach_course_sales"("courseId", "status");

-- CreateIndex
CREATE INDEX "coach_course_sales_counselorId_status_idx" ON "coach_course_sales"("counselorId", "status");

-- AddForeignKey
ALTER TABLE "coach_courses" ADD CONSTRAINT "coach_courses_liveReleaseId_fkey" FOREIGN KEY ("liveReleaseId") REFERENCES "coach_course_releases"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coach_course_releases" ADD CONSTRAINT "coach_course_releases_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "coach_courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coach_course_enrollments" ADD CONSTRAINT "coach_course_enrollments_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "coach_courses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coach_course_enrollments" ADD CONSTRAINT "coach_course_enrollments_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coach_course_enrollments" ADD CONSTRAINT "coach_course_enrollments_releaseId_fkey" FOREIGN KEY ("releaseId") REFERENCES "coach_course_releases"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coach_course_progress" ADD CONSTRAINT "coach_course_progress_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "coach_course_enrollments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coach_course_responses" ADD CONSTRAINT "coach_course_responses_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "coach_course_enrollments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coach_course_sales" ADD CONSTRAINT "coach_course_sales_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "coach_courses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coach_course_sales" ADD CONSTRAINT "coach_course_sales_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "coach_course_enrollments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coach_course_sales" ADD CONSTRAINT "coach_course_sales_buyerUserId_fkey" FOREIGN KEY ("buyerUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Money is integer minor units; the split must add up; a quiz score is a percent.
ALTER TABLE "coach_course_sales" ADD CONSTRAINT "coach_course_sales_amounts_valid" CHECK (
  "grossCents" > 0
  AND "platformTakeCents" >= 0
  AND "platformTakeCents" <= "grossCents"
  AND "platformFeeBps" BETWEEN 0 AND 10000
  AND ("processorFeeCents" IS NULL OR "processorFeeCents" >= 0)
  AND ("coachPayoutCents" IS NULL OR ("coachPayoutCents" >= 0 AND "coachPayoutCents" <= "grossCents" - "platformTakeCents"))
);
ALTER TABLE "coach_course_sales" ADD CONSTRAINT "coach_course_sales_currency_iso" CHECK ("currency" ~ '^[A-Z]{3}$');
-- A transfer id only ever exists on a transferred sale.
ALTER TABLE "coach_course_sales" ADD CONSTRAINT "coach_course_sales_transfer_consistent" CHECK (("stripeTransferId" IS NULL) OR ("status" IN ('TRANSFERRED', 'REFUNDED')));
ALTER TABLE "coach_course_progress" ADD CONSTRAINT "coach_course_progress_score_range" CHECK ("scorePct" IS NULL OR ("scorePct" BETWEEN 0 AND 100));
ALTER TABLE "coach_course_releases" ADD CONSTRAINT "coach_course_releases_number_positive" CHECK ("number" >= 1 AND "activityCount" >= 0);
