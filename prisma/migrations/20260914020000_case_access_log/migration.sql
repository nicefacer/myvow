-- The record of every time a reviewer was told who a case belongs to.
--
-- The review queue was made pseudonymous in the migration before this one's
-- companion work: a reviewer sees a subject token, a risk level, a priority and
-- a brief, and no name. Staff still sometimes need the name -- a safeguarding
-- referral, or a phone call to somebody in danger -- so the answer is not to
-- put it back on the list but to make asking for it an act that leaves a
-- record. This table is that record.
--
-- Nothing here holds the name itself. It holds who asked, whose case, why, from
-- where, and when, which is what an investigation into a misused reveal needs
-- and is the smallest thing that answers it.
--
-- The diff prisma generated for this migration also emitted
-- `DROP INDEX "sermon_chunks_embedding_idx";`. It was removed by hand: that is
-- a pgvector index, invisible to schema.prisma, so every diff proposes dropping
-- it. Leaving the line in would drop a real index on deploy.

-- CreateTable
CREATE TABLE "case_access_events" (
    "id" UUID NOT NULL,
    "reviewId" TEXT NOT NULL,
    "subjectId" UUID,
    "staffUserId" TEXT NOT NULL,
    "reason" VARCHAR(500) NOT NULL,
    "ipAddress" VARCHAR(45),
    "userAgent" VARCHAR(300),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "case_access_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "case_access_events_subjectId_createdAt_idx" ON "case_access_events"("subjectId", "createdAt");

-- CreateIndex
CREATE INDEX "case_access_events_reviewId_createdAt_idx" ON "case_access_events"("reviewId", "createdAt");

-- AddForeignKey
ALTER TABLE "case_access_events" ADD CONSTRAINT "case_access_events_reviewId_fkey" FOREIGN KEY ("reviewId") REFERENCES "human_reviews"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "case_access_events" ADD CONSTRAINT "case_access_events_staffUserId_fkey" FOREIGN KEY ("staffUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- A stated reason, and a real one. The route asks Zod for the same floor, but
-- the route is not the only way a row can be written -- a script, a console, or
-- a caller added later all reach the table directly. "because" is not a reason,
-- and a log full of one-word entries accounts for nothing while looking like it
-- accounts for everything, which is worse than no log because it is trusted.
--
-- btrim before counting, so a row cannot buy its ten characters with spaces.
ALTER TABLE "case_access_events"
  ADD CONSTRAINT "case_access_events_reason_stated"
  CHECK (length(btrim("reason")) >= 10);

-- Append-only: no permitted mutation, and no row-by-row exception.
--
-- business_associate_agreements admits exactly one mutation, a revocation,
-- because a relationship genuinely can end. Nothing equivalent is true here:
-- "this person read that name at that time" either happened or did not, and
-- there is no later fact that revises it. So the trigger refuses every UPDATE
-- and every DELETE without inspecting the row.
--
-- This said "with no exception at all" until
-- 20261027154735_append_only_logs_refuse_truncate, and that was broader than
-- Postgres enforced: a FOR EACH ROW trigger does not fire on TRUNCATE, so one
-- statement emptied the table past this guard. TRUNCATE is refused by a
-- statement-level trigger added there. What remains outside any trigger's
-- reach is DDL -- a role that owns this table can DROP TRIGGER or disable the
-- guards and then do as it likes -- so the claim here is about statements, not
-- about everything.
--
-- That also removes the failure mode the BAA trigger has to work around with
-- its `to_jsonb(NEW) - 'col'` comparison. There, a column added later could
-- become freely rewritable under cover of the permitted change if somebody
-- forgot to update an enumerated list. Here nothing is permitted, so a column
-- added later is frozen the moment it exists and no maintenance can go missing.
--
-- The people this guards against are the people who can reach it: staff with a
-- database session, deleting the row that says they looked up a member they had
-- no business looking up. Deletion has to fail loudly, in the database, where
-- application code cannot be routed around.
CREATE OR REPLACE FUNCTION reject_case_access_mutation() RETURNS TRIGGER AS $fn$
BEGIN
  RAISE EXCEPTION 'case_access_events is append-only (attempted %)', TG_OP;
END;
$fn$ LANGUAGE plpgsql;

CREATE TRIGGER case_access_events_immutable
  BEFORE UPDATE OR DELETE ON "case_access_events"
  FOR EACH ROW EXECUTE FUNCTION reject_case_access_mutation();
