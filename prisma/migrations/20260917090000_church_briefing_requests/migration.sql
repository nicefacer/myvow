-- Briefing requests from the public /church page.
--
-- The page's lead form used to have no action and no handler, so a pastor's
-- name and email were collected in the browser and silently discarded. This
-- table is where POST /api/church/briefing-requests now stores them.
--
-- Only the fields the form asks for are kept, plus the version of the privacy
-- notice shown at collection. No IP or user agent is stored.
--
-- The pgvector DROP INDEX that `migrate diff` emits was removed: Prisma cannot
-- see the index (it is raw SQL in the sermon migration), and it must stay.

-- CreateTable
CREATE TABLE "church_briefing_requests" (
    "id" UUID NOT NULL,
    "leaderName" VARCHAR(120) NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "churchName" VARCHAR(200),
    "weeklyAttendance" INTEGER NOT NULL,
    "privacyNoticeVersion" VARCHAR(40) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "church_briefing_requests_pkey" PRIMARY KEY ("id"),
    -- The route validates the same bounds; the constraint keeps any other
    -- writer (a script, a future admin tool) from storing a nonsense figure.
    CONSTRAINT "church_briefing_requests_attendance_check"
        CHECK ("weeklyAttendance" BETWEEN 1 AND 1000000),
    -- Stored normalised so the per-address limit cannot be sidestepped by case.
    CONSTRAINT "church_briefing_requests_email_normalised_check"
        CHECK ("email" = lower(btrim("email")))
);

-- CreateIndex
CREATE INDEX "church_briefing_requests_email_createdAt_idx" ON "church_briefing_requests"("email", "createdAt");

-- CreateIndex
CREATE INDEX "church_briefing_requests_createdAt_idx" ON "church_briefing_requests"("createdAt");
