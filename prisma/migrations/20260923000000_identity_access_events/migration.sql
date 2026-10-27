-- The record of every time a staff member was told who someone is from a
-- general admin surface -- the user list, reports, a church roster, payroll --
-- as opposed to from a clinical case, which is what case_access_events records.
--
-- The admin lists were made pseudonymous the same way the review queue was: a
-- staff member sees a subject token and operational columns, no name. Staff
-- still sometimes need the name, so the answer is not to put it back on the
-- list but to make asking for it leave a record. This table is that record.
--
-- Nothing here holds the name itself. It holds who asked, whose identity, from
-- which surface, why, from where, and when -- what an investigation into a
-- misused reveal needs, and the smallest thing that answers it.
--
-- Hand-written rather than taken from `prisma migrate diff`: that diff also
-- emits `DROP INDEX "sermon_chunks_embedding_idx";`, the pgvector index that is
-- invisible to schema.prisma and so proposed for dropping on every diff.
-- Leaving it in would drop a real index on deploy.

-- CreateTable
CREATE TABLE "identity_access_events" (
    "id" UUID NOT NULL,
    "subjectId" UUID NOT NULL,
    "staffUserId" TEXT NOT NULL,
    "surface" VARCHAR(64) NOT NULL,
    "reason" VARCHAR(500) NOT NULL,
    "ipAddress" VARCHAR(45),
    "userAgent" VARCHAR(300),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "identity_access_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "identity_access_events_subjectId_createdAt_idx" ON "identity_access_events"("subjectId", "createdAt");

-- CreateIndex
CREATE INDEX "identity_access_events_staffUserId_createdAt_idx" ON "identity_access_events"("staffUserId", "createdAt");

-- AddForeignKey
ALTER TABLE "identity_access_events" ADD CONSTRAINT "identity_access_events_staffUserId_fkey" FOREIGN KEY ("staffUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- A stated reason, and a real one. The route asks Zod for the same floor, but
-- the route is not the only way a row can be written -- a script or a console
-- reaches the table directly. btrim before counting, so a row cannot buy its
-- ten characters with spaces.
--
-- This said it was "the same floor case_access_events enforces", and that was
-- not true when it was written: 20260915010000_case_access_subject_required had
-- replaced that floor eight days earlier, because plain btrim strips the ASCII
-- space alone and ten tabs or ten no-break spaces passed a check whose whole
-- purpose is to refuse padding. This table was created from the version before
-- that fix. 20261027221822_identity_access_reason_floor makes the two agree, by
-- the codepoint list spelled out in the earlier migration.
ALTER TABLE "identity_access_events"
  ADD CONSTRAINT "identity_access_events_reason_stated"
  CHECK (length(btrim("reason")) >= 10);

-- Append-only: no permitted mutation -- the same guarantee case_access_events
-- makes. "this person read that name at that time" either happened or did not,
-- and there is no later fact that revises it, so the trigger refuses every
-- UPDATE and DELETE without inspecting the row. The people this guards against
-- are the people who can reach it: staff with a database session deleting the
-- row that says they looked up someone they had no business looking up.
--
-- This said "with no exception at all", and that was broader than Postgres
-- enforced: a FOR EACH ROW trigger is never offered a TRUNCATE, so the whole
-- log could be emptied in one statement by the sessions it exists to hold to
-- account. 20261027214040_remaining_append_only_logs_refuse_truncate refuses
-- TRUNCATE here. The earlier migration that day closed the same hole on
-- case_access_events and left this one open, so for a few hours the two reveal
-- logs made different promises -- which is what that migration's own comment
-- warns against. What no trigger can reach is DDL: a role that owns this table
-- can drop the guards and then do as it likes, so the claim is about
-- statements, not about everything.
CREATE OR REPLACE FUNCTION reject_identity_access_mutation() RETURNS TRIGGER AS $fn$
BEGIN
  RAISE EXCEPTION 'identity_access_events is append-only (attempted %)', TG_OP;
END;
$fn$ LANGUAGE plpgsql;

CREATE TRIGGER identity_access_events_immutable
  BEFORE UPDATE OR DELETE ON "identity_access_events"
  FOR EACH ROW EXECUTE FUNCTION reject_identity_access_mutation();
