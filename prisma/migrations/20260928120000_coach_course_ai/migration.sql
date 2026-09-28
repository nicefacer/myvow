-- Slice 10: course AI (docs/superpowers/specs/2026-09-28-phase-2-roadmap.md).
--
-- coach_course_ai_jobs is both the durable queue for long AI work (building a
-- course from an outline, reviewing a course) and the ledger of every AI
-- action a coach takes, which the daily quotas count. Written by hand in the
-- shape `prisma migrate diff` emits and applied to a scratch database rebuilt
-- from every earlier migration.

-- CreateEnum
CREATE TYPE "CoachAiJobKind" AS ENUM ('OUTLINE', 'BUILD_COURSE', 'ACTIVITY', 'REWRITE', 'REVIEW');

-- CreateEnum
CREATE TYPE "CoachAiJobStatus" AS ENUM ('QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELLED');

-- CreateTable
CREATE TABLE "coach_course_ai_jobs" (
    "id" UUID NOT NULL,
    "courseId" UUID,
    "requestedByUserId" TEXT NOT NULL,
    "kind" "CoachAiJobKind" NOT NULL,
    "status" "CoachAiJobStatus" NOT NULL DEFAULT 'QUEUED',
    "input" JSONB NOT NULL,
    "state" JSONB,
    "result" JSONB,
    "error" VARCHAR(500),
    "progress" INTEGER NOT NULL DEFAULT 0,
    "total" INTEGER NOT NULL DEFAULT 0,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMPTZ(6),
    "startedAt" TIMESTAMPTZ(6),
    "finishedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "coach_course_ai_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "coach_course_ai_jobs_status_createdAt_idx" ON "coach_course_ai_jobs"("status", "createdAt");

-- CreateIndex
CREATE INDEX "coach_course_ai_jobs_requestedByUserId_kind_createdAt_idx" ON "coach_course_ai_jobs"("requestedByUserId", "kind", "createdAt");

-- CreateIndex
CREATE INDEX "coach_course_ai_jobs_courseId_kind_status_idx" ON "coach_course_ai_jobs"("courseId", "kind", "status");

-- AddForeignKey
ALTER TABLE "coach_course_ai_jobs" ADD CONSTRAINT "coach_course_ai_jobs_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "coach_courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coach_course_ai_jobs" ADD CONSTRAINT "coach_course_ai_jobs_requestedByUserId_fkey" FOREIGN KEY ("requestedByUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Progress can never run backwards past zero or beyond its total.
ALTER TABLE "coach_course_ai_jobs" ADD CONSTRAINT "coach_course_ai_jobs_progress_bounds" CHECK ("progress" >= 0 AND "total" >= 0 AND "progress" <= "total");
ALTER TABLE "coach_course_ai_jobs" ADD CONSTRAINT "coach_course_ai_jobs_attempts_nonnegative" CHECK ("attempts" >= 0);
