-- Order the review queue by danger rather than by arrival.
--
-- human_reviews was read oldest-first, and the only index supporting the queue
-- view was ("status", "createdAt"). A member the assistant had already assessed
-- as urgent therefore waited behind a member who asked yesterday about a
-- communication problem. The assessment exists -- covenant_case_profiles
-- carries "riskLevel" and "crisisClassification" from the assistant's own read
-- of the case -- and the queue simply was not looking at it.
--
-- "priority" is decided once, when the request is made, and then frozen.
-- Recomputing it on read would let a case change places in the queue after a
-- reviewer had already sized their day around it, and would make "how late was
-- this" unanswerable after the fact.
--
-- "dueAt" is stored for the same reason rather than computed from "priority"
-- plus the SLA table. Shortening the urgent window next quarter must not
-- silently restate how late the queue already was.

-- Declared worst-first on purpose. A Postgres enum sorts in declaration order,
-- so a plain ORDER BY "priority", "dueAt" is already the order a reviewer
-- should work the list in, with no CASE expression to get backwards.
CREATE TYPE "ReviewPriority" AS ENUM ('URGENT', 'HIGH', 'NORMAL');

ALTER TABLE "human_reviews"
  ADD COLUMN "priority" "ReviewPriority" NOT NULL DEFAULT 'NORMAL';

-- Added nullable, backfilled, then made NOT NULL. "dueAt" has no default and
-- rows already exist, so adding it NOT NULL in one statement fails outright on
-- any database with a single review in it.
ALTER TABLE "human_reviews" ADD COLUMN "dueAt" TIMESTAMPTZ(6);

-- Existing rows get the NORMAL window, 1440 minutes, measured from when the
-- member asked. That deliberately matches what the queue was already doing --
-- the old view sorted PENDING by "createdAt" -- so this migration reorders
-- nothing by itself and no case silently becomes late the moment it is
-- applied. Cases only start sorting by danger once the application begins
-- writing a priority, which it does from the request onward.
--
-- Rows that are already COMPLETED or CANCELLED get a "dueAt" too. It is the
-- deadline the request had, not a claim that anything is still owed, and
-- leaving it null would mean the column could not be NOT NULL and every reader
-- would have to handle an absent deadline forever.
--
-- AT TIME ZONE 'UTC' is not decoration, and is here for the reason it was in
-- the review_status migration: "createdAt" is timestamp WITHOUT time zone and
-- "dueAt" is WITH, so a bare assignment reads the naive value in whatever the
-- session "TimeZone" happens to be -- exact on a UTC server, silently hours off
-- anywhere else. Prisma writes UTC into that column, so naming UTC is what the
-- stored value actually means, and hours matter to a deadline measured in them.
UPDATE "human_reviews"
  SET "dueAt" = ("createdAt" AT TIME ZONE 'UTC') + INTERVAL '1440 minutes'
  WHERE "dueAt" IS NULL;

ALTER TABLE "human_reviews" ALTER COLUMN "dueAt" SET NOT NULL;

-- "priority" is left at the NORMAL default for existing rows rather than being
-- derived here from each case's assessment. Two reasons, and the second is the
-- one that matters. First, there is nothing to derive: "riskLevel" and
-- "crisisClassification" are null on every covenant_case_profiles row that a
-- review points at, because no code path currently writes them. Second, the
-- mapping from an assessment to a priority lives in src/lib/reviews/priority.ts
-- and would have to be restated in SQL to be applied here -- two copies of a
-- safety-ordering rule that nothing keeps in step, where the SQL copy is the
-- one no test exercises.

-- The queue view reads exactly this: what is still waiting, worst first,
-- longest-overdue first within a tier. The older ("status", "createdAt") index
-- stays -- it still answers "what is the oldest thing outstanding", which is a
-- different question and one staff dashboards ask directly.
CREATE INDEX "human_reviews_status_priority_dueAt_idx" ON "human_reviews"("status", "priority", "dueAt");
