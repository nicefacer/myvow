-- Which /admin pages an administrator has handed to a named staff member or
-- ambassador, and the record of every grant and revocation.
--
-- Revoking a page deletes its admin_page_grants row, so that table cannot say a
-- revocation ever happened. admin_page_grant_events is the only trace, and it is
-- written in the same transaction as the change it describes.
--
-- The diff prisma generated for this migration also emitted
-- `DROP INDEX "sermon_chunks_embedding_idx";`. It was removed by hand: that is
-- a pgvector index, invisible to schema.prisma, so every diff proposes dropping
-- it. Leaving the line in would drop a real index on deploy.

-- CreateEnum
CREATE TYPE "AdminPageGrantAction" AS ENUM ('GRANTED', 'REVOKED');

-- CreateTable
CREATE TABLE "admin_page_grants" (
    "id" UUID NOT NULL,
    "userId" TEXT NOT NULL,
    "pageKey" VARCHAR(64) NOT NULL,
    "grantedById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_page_grants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_page_grant_events" (
    "id" UUID NOT NULL,
    "action" "AdminPageGrantAction" NOT NULL,
    "userId" TEXT NOT NULL,
    "pageKey" VARCHAR(64) NOT NULL,
    "actorId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_page_grant_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "admin_page_grants_pageKey_idx" ON "admin_page_grants"("pageKey");

-- CreateIndex
CREATE UNIQUE INDEX "admin_page_grants_userId_pageKey_key" ON "admin_page_grants"("userId", "pageKey");

-- CreateIndex
CREATE INDEX "admin_page_grant_events_userId_createdAt_idx" ON "admin_page_grant_events"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "admin_page_grant_events_pageKey_createdAt_idx" ON "admin_page_grant_events"("pageKey", "createdAt");

-- AddForeignKey
ALTER TABLE "admin_page_grants" ADD CONSTRAINT "admin_page_grants_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_page_grants" ADD CONSTRAINT "admin_page_grants_grantedById_fkey" FOREIGN KEY ("grantedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_page_grant_events" ADD CONSTRAINT "admin_page_grant_events_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_page_grant_events" ADD CONSTRAINT "admin_page_grant_events_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Append-only -- no permitted mutation -- for the reason case_access_events
-- and review_claim_events give: "this admin revoked that page at that time" has no
-- later revision, and the people able to reach this table with a database
-- session are the admins it records. The realistic misuse is deleting the row
-- that says a page was ever granted, or flipping a REVOKED row to GRANTED, and
-- because revocation leaves no row anywhere else, nothing would show either had
-- happened. It has to fail in the database, where application code cannot be
-- routed around. Refusing every UPDATE without inspecting the row also means a
-- column added later is frozen the moment it exists.
--
-- A FOR EACH ROW trigger does not fire on TRUNCATE, so this guard could be
-- stepped over by one statement until
-- 20261027154735_append_only_logs_refuse_truncate, which refuses TRUNCATE on
-- this table as well.
--
-- Both user foreign keys on the events table are RESTRICT, so deleting a user
-- the log names is refused as a plain foreign-key violation instead of a
-- cascade running into this trigger halfway through.
CREATE OR REPLACE FUNCTION reject_admin_page_grant_event_mutation() RETURNS TRIGGER AS $fn$
BEGIN
  RAISE EXCEPTION 'admin_page_grant_events is append-only (attempted %)', TG_OP;
END;
$fn$ LANGUAGE plpgsql;

CREATE TRIGGER admin_page_grant_events_immutable
  BEFORE UPDATE OR DELETE ON "admin_page_grant_events"
  FOR EACH ROW EXECUTE FUNCTION reject_admin_page_grant_event_mutation();
