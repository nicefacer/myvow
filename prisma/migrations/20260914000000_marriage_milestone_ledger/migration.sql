-- Division 1's milestone ledger. Layered over CourseProgress and
-- RestorationPlan rather than duplicating them: those record ticks inside one
-- piece of work, this records what a couple has actually reached across all of
-- it. Keyed on subjectId, never userId.
CREATE TYPE "MarriageMilestoneKind" AS ENUM (
  'PREMARITAL_COURSE_COMPLETED',
  'RESTORATION_COURSE_COMPLETED',
  'RESTORATION_PLAN_COMPLETED',
  'FIRST_COUNSELING_SESSION',
  'CUSTOM'
);

CREATE TABLE "marriage_milestone_ledger" (
    "id" UUID NOT NULL,
    "subjectId" UUID NOT NULL,
    "partnerSubjectId" UUID,
    "kind" "MarriageMilestoneKind" NOT NULL,
    "label" VARCHAR(200) NOT NULL,
    "sourceType" VARCHAR(60),
    "sourceId" VARCHAR(64),
    "achievedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "marriage_milestone_ledger_pkey" PRIMARY KEY ("id")
);

-- Recording the same milestone twice from the same source is a retry, not a
-- second achievement.
CREATE UNIQUE INDEX "marriage_milestone_ledger_subjectId_kind_sourceId_key"
  ON "marriage_milestone_ledger"("subjectId", "kind", "sourceId");

CREATE INDEX "marriage_milestone_ledger_subjectId_achievedAt_idx"
  ON "marriage_milestone_ledger"("subjectId", "achievedAt");
