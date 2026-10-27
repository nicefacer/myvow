-- The durable history of who held a member's case, and who moved it.
--
-- human_reviews can say only what a case is now. Its
-- human_reviews_status_fields_agree CHECK forces a release back to PENDING to
-- null "reviewerId" and "claimedAt", so a released row is bit-identical to one
-- nobody ever opened, and the fact that a named reviewer held a member's
-- clinical case is gone from it. Until this migration the only other record
-- was a logAudit line, and logAudit swallows its own write failures: a release
-- could succeed while the only evidence of the claim it erased was silently
-- lost.
--
-- Every transition in src/lib/reviews/transitions.ts now writes one row here
-- inside the same transaction as its UPDATE, and fails if the row cannot be
-- written. Nothing here holds a name: a pseudonym, staff account ids, the move,
-- the state it was made from, a reason, and a time.
--
-- The diff prisma generated for this migration also emitted
-- `DROP INDEX "sermon_chunks_embedding_idx";`. It was removed by hand: that is
-- a pgvector index, invisible to schema.prisma, so every diff proposes dropping
-- it. Leaving the line in would drop a real index on deploy.

-- CreateEnum
CREATE TYPE "ReviewClaimEventKind" AS ENUM ('CLAIM', 'COMPLETE', 'CANCEL', 'RELEASE');

-- CreateEnum
CREATE TYPE "ReviewClaimEventActor" AS ENUM ('STAFF', 'MEMBER', 'ACCOUNT_DELETION');

-- CreateTable
CREATE TABLE "review_claim_events" (
    "id" UUID NOT NULL,
    "reviewId" TEXT NOT NULL,
    "subjectId" UUID NOT NULL,
    "kind" "ReviewClaimEventKind" NOT NULL,
    "fromStatus" "ReviewStatus" NOT NULL,
    "actorKind" "ReviewClaimEventActor" NOT NULL,
    "staffUserId" TEXT,
    "previousHolderId" TEXT,
    "reason" VARCHAR(1000),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "review_claim_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "review_claim_events_subjectId_createdAt_idx" ON "review_claim_events"("subjectId", "createdAt");

-- CreateIndex
CREATE INDEX "review_claim_events_reviewId_createdAt_idx" ON "review_claim_events"("reviewId", "createdAt");

-- CreateIndex
CREATE INDEX "review_claim_events_previousHolderId_createdAt_idx" ON "review_claim_events"("previousHolderId", "createdAt");

-- CreateIndex
CREATE INDEX "review_claim_events_staffUserId_createdAt_idx" ON "review_claim_events"("staffUserId", "createdAt");

-- AddForeignKey
ALTER TABLE "review_claim_events" ADD CONSTRAINT "review_claim_events_reviewId_fkey" FOREIGN KEY ("reviewId") REFERENCES "human_reviews"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "review_claim_events" ADD CONSTRAINT "review_claim_events_staffUserId_fkey" FOREIGN KEY ("staffUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "review_claim_events" ADD CONSTRAINT "review_claim_events_previousHolderId_fkey" FOREIGN KEY ("previousHolderId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Who may have made each move.
--
-- A member may only ever withdraw their own request, and only one nobody had
-- picked up -- cancelReview refuses them anything else. Every other move is
-- staff, and a staff move with no staff account attached accounts for nobody.
-- A member move carries no user id at all: the member is already named by
-- "subjectId", and their User.id beside a clinical event adds an identity key
-- and no information.
--
-- ACCOUNT_DELETION is the withdrawal src/lib/account-deletion.ts makes when a
-- member deletes their account with a case still open. This table holds a
-- Restrict key on the review and cannot be erased, so a case that has any
-- history can no longer be deleted with the account; it is withdrawn and
-- de-identified instead, from whichever open state it was in, and the row says
-- that is what happened rather than attributing it to a person.
ALTER TABLE "review_claim_events"
  ADD CONSTRAINT "review_claim_events_actor_agrees"
  CHECK (
    ("actorKind" = 'STAFF' AND "staffUserId" IS NOT NULL)
    OR (
      "actorKind" = 'MEMBER' AND "staffUserId" IS NULL
      AND "kind" = 'CANCEL' AND "fromStatus" = 'PENDING'
    )
    OR (
      "actorKind" = 'ACCOUNT_DELETION' AND "staffUserId" IS NULL
      AND "kind" = 'CANCEL'
    )
  );

-- The state each move may start from, mirroring PERMITTED in
-- src/lib/reviews/status.ts. The status table decides before the write; this
-- stops a row that describes an impossible move being written by anything that
-- skipped it -- a script, a console, a caller added later.
ALTER TABLE "review_claim_events"
  ADD CONSTRAINT "review_claim_events_from_status_agrees"
  CHECK (
    ("kind" = 'CLAIM' AND "fromStatus" = 'PENDING')
    OR ("kind" = 'COMPLETE' AND "fromStatus" = 'CLAIMED')
    OR ("kind" = 'CANCEL' AND "fromStatus" IN ('PENDING', 'CLAIMED'))
    OR ("kind" = 'RELEASE' AND "fromStatus" = 'CLAIMED')
  );

-- The previous holder, which is the fact a release exists to preserve.
--
-- human_reviews_status_fields_agree requires a CLAIMED row to name a reviewer
-- and a PENDING row to name nobody, so the holder before the move is fully
-- determined by the state it was made from. Requiring it here is what makes a
-- RELEASE row impossible to write without the name the release erased. A
-- completion is by the holder and nobody else, so the two ids must agree.
ALTER TABLE "review_claim_events"
  ADD CONSTRAINT "review_claim_events_holder_agrees"
  CHECK (
    ("fromStatus" = 'PENDING' AND "previousHolderId" IS NULL)
    OR ("fromStatus" = 'CLAIMED' AND "previousHolderId" IS NOT NULL)
  );

ALTER TABLE "review_claim_events"
  ADD CONSTRAINT "review_claim_events_completed_by_holder"
  -- COALESCE because a comparison against NULL is NULL, and a NULL CHECK
  -- passes. The other constraints already forbid either side being null on a
  -- COMPLETE, but this one should not depend on them to mean what it says.
  CHECK ("kind" <> 'COMPLETE' OR COALESCE("staffUserId" = "previousHolderId", false));

-- A stated reason where one is owed, measured the way the application
-- measures it.
--
-- Staff cancelling or releasing are deciding about somebody else's clinical
-- case, so the reason is required with the same ten-character floor the reveal
-- log uses: a log of one-word entries accounts for nothing while looking like it
-- accounts for everything. Every other row carries no reason. A member owes
-- nobody an explanation for withdrawing, and whatever they did write is kept
-- out of this table on purpose: it cannot be erased, and a member's own words
-- must not outlive their account deletion. Claim and complete collect no
-- reason; a completion's answer is in "reviewerFeedback" and is never copied
-- here.
--
-- The trim set is the one String.prototype.trim removes, spelled out by
-- codepoint exactly as case_access_events_reason_stated spells it (see
-- 20260915010000_case_access_subject_required for the list and why). Plain
-- btrim strips only the ASCII space, so ten tabs or ten no-break spaces would
-- have passed a floor whose whole purpose is to refuse padding. chr() and ||
-- are IMMUTABLE, so this is legal in a CHECK, and the file stays plain ASCII.
ALTER TABLE "review_claim_events"
  ADD CONSTRAINT "review_claim_events_reason_stated"
  CHECK (
    CASE
      WHEN "kind" IN ('CLAIM', 'COMPLETE') THEN "reason" IS NULL
      WHEN "actorKind" <> 'STAFF' THEN "reason" IS NULL
      -- A null staff reason is refused here and not by the comparison below:
      -- length(NULL) is NULL, and a CHECK that evaluates to NULL passes, so a
      -- staff release with no reason at all would otherwise be admitted.
      WHEN "reason" IS NULL THEN false
      ELSE
        length(
          btrim(
            "reason",
            chr(9) || chr(10) || chr(11) || chr(12) || chr(13) || chr(32) ||
            chr(160) || chr(5760) ||
            chr(8192) || chr(8193) || chr(8194) || chr(8195) || chr(8196) ||
            chr(8197) || chr(8198) || chr(8199) || chr(8200) || chr(8201) ||
            chr(8202) ||
            chr(8232) || chr(8233) || chr(8239) || chr(8287) ||
            chr(12288) || chr(65279)
          )
        ) >= 10
    END
  );

-- Append-only -- no permitted mutation -- for the reason case_access_events
-- gives: "this supervisor released that reviewer's claim at that time" has no
-- later revision. The people able to reach this table with a database session
-- are the people it records, and the realistic misuse is deleting the row that
-- says a case was taken away from somebody. It has to fail in the database,
-- where application code cannot be routed around. Refusing every UPDATE
-- without inspecting the row also means a column added later is frozen the
-- moment it exists.
--
-- A FOR EACH ROW trigger does not fire on TRUNCATE, so until
-- 20261027154735_append_only_logs_refuse_truncate this guard could be stepped
-- over by one statement. That migration refuses TRUNCATE here too.
CREATE OR REPLACE FUNCTION reject_review_claim_event_mutation() RETURNS TRIGGER AS $fn$
BEGIN
  RAISE EXCEPTION 'review_claim_events is append-only (attempted %)', TG_OP;
END;
$fn$ LANGUAGE plpgsql;

CREATE TRIGGER review_claim_events_immutable
  BEFORE UPDATE OR DELETE ON "review_claim_events"
  FOR EACH ROW EXECUTE FUNCTION reject_review_claim_event_mutation();
