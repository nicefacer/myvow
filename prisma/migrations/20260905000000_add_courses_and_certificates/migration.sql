-- Digital courses and certificates of completion.
--
-- Platform-sold curriculum: no counselor delivers these, so no escrow is
-- involved and nothing is disputed over delivery. Purchases are a direct
-- platform charge.
--
-- Course progress is not PHI -- pre-marital education is not healthcare.
-- Reflection answers and the AI draft are still sealed, because a couple's
-- written expectations of marriage are sensitive whether or not they are
-- health information.
--
-- No certificate exists until a named person approves it. The token is the
-- credential: 32 random bytes, never sequential, because a minister verifies
-- a certificate by presenting it.
-- CreateEnum
CREATE TYPE "CourseTier" AS ENUM ('SINGLE', 'COUPLE');

-- CreateEnum
CREATE TYPE "CourseQuestionKind" AS ENUM ('OBJECTIVE', 'REFLECTION');

-- CreateEnum
CREATE TYPE "EnrollmentStatus" AS ENUM ('PENDING_PAYMENT', 'ACTIVE', 'COMPLETED');

-- CreateEnum
CREATE TYPE "CertificateReviewStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateTable
CREATE TABLE "courses" (
    "id" UUID NOT NULL,
    "slug" VARCHAR(80) NOT NULL,
    "title" VARCHAR(150) NOT NULL,
    "description" TEXT NOT NULL,
    "singlePriceCents" INTEGER NOT NULL,
    "couplePriceCents" INTEGER NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "passMarkBps" INTEGER NOT NULL DEFAULT 7000,
    "isPublished" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "courses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "course_modules" (
    "id" UUID NOT NULL,
    "courseId" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "title" VARCHAR(150) NOT NULL,
    "bodyMarkdown" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "course_modules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "course_questions" (
    "id" UUID NOT NULL,
    "moduleId" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "kind" "CourseQuestionKind" NOT NULL,
    "prompt" TEXT NOT NULL,
    "options" JSONB,
    "correctOptionIndex" INTEGER,
    "points" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "course_questions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "course_enrollments" (
    "id" UUID NOT NULL,
    "courseId" UUID NOT NULL,
    "purchaserSubjectId" UUID NOT NULL,
    "partnerSubjectId" UUID,
    "tier" "CourseTier" NOT NULL,
    "seatCount" INTEGER NOT NULL,
    "paidCents" INTEGER NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "gatewayPaymentRef" VARCHAR(100) NOT NULL,
    "status" "EnrollmentStatus" NOT NULL DEFAULT 'PENDING_PAYMENT',
    "partnerInviteEmail" VARCHAR(200),
    "partnerInviteToken" VARCHAR(64),
    "partnerAcceptedAt" TIMESTAMPTZ(6),
    "completedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "course_enrollments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "course_progress" (
    "id" UUID NOT NULL,
    "enrollmentId" UUID NOT NULL,
    "subjectId" UUID NOT NULL,
    "moduleId" UUID NOT NULL,
    "completedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "course_progress_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "course_answers" (
    "id" UUID NOT NULL,
    "enrollmentId" UUID NOT NULL,
    "subjectId" UUID NOT NULL,
    "questionId" UUID NOT NULL,
    "selectedOptionIndex" INTEGER,
    "encryptedFreeText" BYTEA,
    "keyVersion" INTEGER NOT NULL DEFAULT 1,
    "isCorrect" BOOLEAN,
    "pointsAwarded" INTEGER NOT NULL DEFAULT 0,
    "answeredAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "course_answers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "certificate_reviews" (
    "id" UUID NOT NULL,
    "enrollmentId" UUID NOT NULL,
    "objectiveScoreBps" INTEGER NOT NULL,
    "encryptedAiDraft" BYTEA,
    "aiModelVersion" VARCHAR(60),
    "keyVersion" INTEGER NOT NULL DEFAULT 1,
    "status" "CertificateReviewStatus" NOT NULL DEFAULT 'PENDING',
    "reviewedByUserId" TEXT,
    "reviewNote" VARCHAR(1000),
    "reviewedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "certificate_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "certificates" (
    "id" UUID NOT NULL,
    "enrollmentId" UUID NOT NULL,
    "token" VARCHAR(64) NOT NULL,
    "contentHash" VARCHAR(64) NOT NULL,
    "recipientNames" VARCHAR(200) NOT NULL,
    "courseTitle" VARCHAR(150) NOT NULL,
    "completedOn" DATE NOT NULL,
    "issuedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "certificates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "certificate_deliveries" (
    "id" UUID NOT NULL,
    "certificateId" UUID NOT NULL,
    "recipientName" VARCHAR(150) NOT NULL,
    "recipientEmail" VARCHAR(200) NOT NULL,
    "authorizedBySubjectId" UUID NOT NULL,
    "authorizedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ipAddress" VARCHAR(45),
    "sentAt" TIMESTAMPTZ(6),

    CONSTRAINT "certificate_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "courses_slug_key" ON "courses"("slug");

-- CreateIndex
CREATE INDEX "courses_isPublished_slug_idx" ON "courses"("isPublished", "slug");

-- CreateIndex
CREATE UNIQUE INDEX "course_modules_courseId_position_key" ON "course_modules"("courseId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "course_questions_moduleId_position_key" ON "course_questions"("moduleId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "course_enrollments_gatewayPaymentRef_key" ON "course_enrollments"("gatewayPaymentRef");

-- CreateIndex
CREATE UNIQUE INDEX "course_enrollments_partnerInviteToken_key" ON "course_enrollments"("partnerInviteToken");

-- CreateIndex
CREATE INDEX "course_enrollments_purchaserSubjectId_status_idx" ON "course_enrollments"("purchaserSubjectId", "status");

-- CreateIndex
CREATE INDEX "course_enrollments_partnerSubjectId_idx" ON "course_enrollments"("partnerSubjectId");

-- CreateIndex
CREATE UNIQUE INDEX "course_progress_enrollmentId_subjectId_moduleId_key" ON "course_progress"("enrollmentId", "subjectId", "moduleId");

-- CreateIndex
CREATE UNIQUE INDEX "course_answers_enrollmentId_subjectId_questionId_key" ON "course_answers"("enrollmentId", "subjectId", "questionId");

-- CreateIndex
CREATE UNIQUE INDEX "certificate_reviews_enrollmentId_key" ON "certificate_reviews"("enrollmentId");

-- CreateIndex
CREATE INDEX "certificate_reviews_status_createdAt_idx" ON "certificate_reviews"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "certificates_enrollmentId_key" ON "certificates"("enrollmentId");

-- CreateIndex
CREATE UNIQUE INDEX "certificates_token_key" ON "certificates"("token");

-- CreateIndex
CREATE INDEX "certificate_deliveries_certificateId_authorizedAt_idx" ON "certificate_deliveries"("certificateId", "authorizedAt");

-- AddForeignKey
ALTER TABLE "course_modules" ADD CONSTRAINT "course_modules_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_questions" ADD CONSTRAINT "course_questions_moduleId_fkey" FOREIGN KEY ("moduleId") REFERENCES "course_modules"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_enrollments" ADD CONSTRAINT "course_enrollments_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_progress" ADD CONSTRAINT "course_progress_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "course_enrollments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_progress" ADD CONSTRAINT "course_progress_moduleId_fkey" FOREIGN KEY ("moduleId") REFERENCES "course_modules"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_answers" ADD CONSTRAINT "course_answers_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "course_enrollments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_answers" ADD CONSTRAINT "course_answers_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "course_questions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "certificate_reviews" ADD CONSTRAINT "certificate_reviews_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "course_enrollments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "course_enrollments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "certificate_deliveries" ADD CONSTRAINT "certificate_deliveries_certificateId_fkey" FOREIGN KEY ("certificateId") REFERENCES "certificates"("id") ON DELETE CASCADE ON UPDATE CASCADE;

