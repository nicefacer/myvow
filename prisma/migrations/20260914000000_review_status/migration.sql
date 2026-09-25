-- A status the review queue cannot misspell.
--
-- human_reviews."status" was free text defaulting to 'PENDING', and the only
-- other value the application ever wrote was 'REVIEWED'. A queue worked by hand
-- acquires several spellings of "done" the moment it has more than one
-- operator, and every count of what is outstanding then disagrees with every
-- other. This replaces the column with an enum, records when each terminal
-- state was reached, and makes the database refuse a row whose columns
-- contradict its state.
--
-- CANCELLED exists so a request that was withdrawn or superseded can leave the
-- queue without pretending anybody answered it.

CREATE TYPE "ReviewStatus" AS ENUM ('PENDING', 'CLAIMED', 'COMPLETED', 'CANCELLED');

ALTER TABLE "human_reviews" ADD COLUMN "status_next" "ReviewStatus" NOT NULL DEFAULT 'PENDING';

-- The backfill decides each row from its free text AND from whether it names a
-- reviewer, because the CHECK added below is about both together and a mapping
-- that looked only at the text would produce rows the constraint then refuses.
--
-- 'REVIEWED' and 'COMPLETED' with a reviewer become COMPLETED. The same text
-- with no reviewer becomes CANCELLED: a finished case that names nobody is a
-- case no one can be asked about, which is the exact claim COMPLETED is
-- supposed to carry. Nothing is destroyed by that -- "submittedSummary" and
-- "reviewerFeedback" stay on the row, so whatever was actually said can still
-- be read and the row reopened by hand.
--
-- 'PENDING' that already names a reviewer becomes CLAIMED rather than being
-- cancelled. That row is an unanswered request from a member, and quietly
-- removing an unanswered request from the queue is the one outcome nobody
-- would notice.
--
-- 'CLAIMED' that names nobody lands as PENDING for the same reason, and it is
-- the stronger case: a claimed row is by definition still unanswered, so it is
-- further from resolution than the PENDING row above, not closer. The claim
-- itself is lost, but a claim with no reviewer cannot be attributed to anyone
-- and is therefore nothing to lose. Cancelling it instead would drop a waiting
-- member out of every queue view -- the staff and admin dashboards both count
-- only PENDING, and nothing in the UI shows cancelled rows -- with nobody told.
--
-- Anything else is a value nobody can account for, and guessing it into a live
-- state means guessing what a person meant by it. It becomes CANCELLED, which
-- asserts only that it is out of the queue and not that it was answered.
UPDATE "human_reviews" SET "status_next" =
  CASE
    WHEN upper(trim("status")) = 'PENDING' AND "reviewerId" IS NULL     THEN 'PENDING'::"ReviewStatus"
    WHEN upper(trim("status")) = 'PENDING' AND "reviewerId" IS NOT NULL THEN 'CLAIMED'::"ReviewStatus"
    WHEN upper(trim("status")) = 'CLAIMED' AND "reviewerId" IS NOT NULL THEN 'CLAIMED'::"ReviewStatus"
    WHEN upper(trim("status")) = 'CLAIMED' AND "reviewerId" IS NULL     THEN 'PENDING'::"ReviewStatus"
    WHEN upper(trim("status")) IN ('REVIEWED', 'COMPLETED') AND "reviewerId" IS NOT NULL
      THEN 'COMPLETED'::"ReviewStatus"
    ELSE 'CANCELLED'::"ReviewStatus"
  END;

ALTER TABLE "human_reviews" DROP COLUMN "status";
ALTER TABLE "human_reviews" RENAME COLUMN "status_next" TO "status";

ALTER TABLE "human_reviews" ADD COLUMN "claimedAt"   TIMESTAMPTZ(6);
ALTER TABLE "human_reviews" ADD COLUMN "completedAt" TIMESTAMPTZ(6);
ALTER TABLE "human_reviews" ADD COLUMN "cancelledAt" TIMESTAMPTZ(6);

-- Timestamps for rows that predate these columns, all taken from "updatedAt",
-- which is the last time anything about the row moved. For a completed row
-- that is exact rather than approximate: the code being replaced here set
-- "status" and "reviewerId" in a single update, so under it the moment a case
-- was claimed genuinely was the moment it was completed. "createdAt" would be
-- the wrong source -- it is when the member asked, not when a reviewer acted.
--
-- AT TIME ZONE 'UTC' is not decoration. "updatedAt" is timestamp WITHOUT time
-- zone and these three columns are WITH, so a bare assignment would read the
-- naive value in whatever the session "TimeZone" happens to be -- exact on a
-- UTC server, silently hours off anywhere else. Prisma writes UTC into that
-- column, so naming UTC is what the stored value actually means, and these
-- columns are the record of when a member's case was closed.
UPDATE "human_reviews" SET "claimedAt" = "updatedAt" AT TIME ZONE 'UTC'
  WHERE "status" IN ('CLAIMED', 'COMPLETED') AND "claimedAt" IS NULL;
UPDATE "human_reviews" SET "completedAt" = "updatedAt" AT TIME ZONE 'UTC'
  WHERE "status" = 'COMPLETED' AND "completedAt" IS NULL;
UPDATE "human_reviews" SET "cancelledAt" = "updatedAt" AT TIME ZONE 'UTC'
  WHERE "status" = 'CANCELLED' AND "cancelledAt" IS NULL;

-- A claimed row must name its reviewer, and a finished row must say when it
-- finished. Without this the queue can hold a case that is claimed by nobody,
-- which is indistinguishable from a case nobody has noticed.
--
-- The COMPLETED branch is deliberately not relaxed for rows that predate
-- claiming. Relaxing it would relax it for every row written from here on, and
-- a future caller that completed a case without ever claiming it would then
-- pass unremarked -- which is the failure the constraint exists to catch. The
-- backfill above resolves the old rows instead, so this is enforced against
-- live data rather than fitted around it.
--
-- The two terminal branches each rule the other's timestamp out, so a row
-- cannot claim to be both answered and withdrawn. Without that, the obvious
-- cancel -- UPDATE ... SET "status" = 'CANCELLED', "cancelledAt" = now() --
-- applied to an already COMPLETED case is admitted with "completedAt" still
-- set, and count(*) WHERE "status" = 'COMPLETED' stops agreeing with count(*)
-- WHERE "completedAt" IS NOT NULL. Leaving the old column behind is the default
-- behaviour of an UPDATE, not a bug anyone would write on purpose, which is
-- exactly why the database has to be the one to refuse it.
--
-- CANCELLED still permits "reviewerId" and "claimedAt", because CLAIMED ->
-- CANCELLED is a legal transition and a reviewer who withdrew a case they had
-- opened should stay named on it. The only thing a cancelled row may not claim
-- is that it was ever completed.
ALTER TABLE "human_reviews"
  ADD CONSTRAINT "human_reviews_status_fields_agree"
  CHECK (
    ("status" = 'PENDING'   AND "reviewerId" IS NULL     AND "claimedAt" IS NULL     AND "completedAt" IS NULL AND "cancelledAt" IS NULL)
    OR ("status" = 'CLAIMED'   AND "reviewerId" IS NOT NULL AND "claimedAt" IS NOT NULL AND "completedAt" IS NULL AND "cancelledAt" IS NULL)
    OR ("status" = 'COMPLETED' AND "reviewerId" IS NOT NULL AND "claimedAt" IS NOT NULL AND "completedAt" IS NOT NULL AND "cancelledAt" IS NULL)
    OR ("status" = 'CANCELLED' AND "cancelledAt" IS NOT NULL AND "completedAt" IS NULL)
  );

-- The queue view reads by state and age: the oldest thing still waiting is the
-- question staff ask first.
CREATE INDEX "human_reviews_status_createdAt_idx" ON "human_reviews"("status", "createdAt");
