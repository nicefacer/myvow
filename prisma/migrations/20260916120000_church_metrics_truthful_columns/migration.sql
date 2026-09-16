-- The church dashboard now shows only figures computed from data and passed
-- through small-cell suppression (src/lib/church/analytics.ts). This migration
-- makes the rollup table and the course catalogue able to say that truthfully.
--
-- The generated diff also emitted DROP INDEX "sermon_chunks_embedding_idx";
-- it was stripped, as in every migration since 20260909000000. Prisma cannot
-- see the pgvector index and always proposes dropping it.

-- idx_metrics_church_date duplicated the (churchId, trackingDate) unique
-- index column for column. The unique already serves every lookup.
DROP INDEX "idx_metrics_church_date";

-- Restoration, conflict-resolution and escalation counts are never collected
-- for a church: the dashboard promises a church it will never learn who is in
-- trouble, and in a small congregation even a count does that. NULL says "not
-- collected"; the old default of 0 said "nobody", which was never measured.
ALTER TABLE "church_dashboard_metrics" ALTER COLUMN "marriageRestorationSessionsCount" DROP NOT NULL,
ALTER COLUMN "marriageRestorationSessionsCount" DROP DEFAULT,
ALTER COLUMN "conflictResolutionSessionsCount" DROP NOT NULL,
ALTER COLUMN "conflictResolutionSessionsCount" DROP DEFAULT,
ALTER COLUMN "escalationsToHumanCount" DROP NOT NULL,
ALTER COLUMN "escalationsToHumanCount" DROP DEFAULT;

-- Any row written before this migration carries a 0 nobody measured.
UPDATE "church_dashboard_metrics"
SET "marriageRestorationSessionsCount" = NULL,
    "conflictResolutionSessionsCount" = NULL,
    "escalationsToHumanCount" = NULL;

-- Fail closed: a course is counted on a church dashboard only once someone
-- marks it as a preparation or learning course.
ALTER TABLE "courses" ADD COLUMN     "shownInChurchAggregates" BOOLEAN NOT NULL DEFAULT false;

-- The one course the catalogue seeds is a marriage-preparation course
-- (scripts/seed-courses.ts). Mark it where it already exists, so an existing
-- database agrees with a freshly seeded one.
UPDATE "courses" SET "shownInChurchAggregates" = true
WHERE "slug" = 'biblical-home-blueprint' AND "audience" = 'CLIENT';
