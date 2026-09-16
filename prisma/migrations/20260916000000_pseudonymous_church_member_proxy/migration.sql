-- church_member_proxies: hold the pseudonym, and allow more than one church.
--
-- 20260915183425_add_b2b_analytics created this table with a "globalUserId"
-- column meant to hold the real User.id, beside a churchId. That re-links a
-- person's identity to their church engagement, which is the thing every
-- analytic and clinical table here avoids by keying on User.subjectId instead.
-- The specification itself calls this table anonymized and isolated from the
-- chat tables. The column now holds User.subjectId and is named "subjectId",
-- like every other pseudonymous column in the schema, so nobody reading a
-- query has to remember that "globalUserId" does not mean the user id.
--
-- The old global unique on that column allowed a person to belong to one
-- church on the whole platform; enrolling them in a second congregation would
-- have failed. It is replaced by a unique on (churchId, subjectId).
--
-- A rename, not the drop-and-add prisma generated. Dropping would silently
-- discard rows on any database that has some; renaming without checking would
-- silently relabel whatever the rows hold as pseudonyms. So the rows are
-- checked first and the migration refuses to continue if any value is not
-- already a known subjectId. User.id is a cuid (text) and the column is UUID,
-- so a real id could only have been stored for a user whose id happens to be
-- uuid-shaped -- the check names that case explicitly. No automatic
-- conversion is attempted: a value that is neither is not something this
-- migration can honestly map to a person.
--
-- The diff prisma generated for this migration also emitted
-- `DROP INDEX "sermon_chunks_embedding_idx";`. It was removed by hand: that is
-- a pgvector index, invisible to schema.prisma, so every diff proposes dropping
-- it. Leaving the line in would drop a real index on deploy.

DO $$
DECLARE
  real_ids   integer;
  unresolved integer;
BEGIN
  SELECT count(*) INTO real_ids
  FROM "church_member_proxies" AS p
  JOIN "User" AS u ON u."id" = p."globalUserId"::text;

  IF real_ids > 0 THEN
    RAISE EXCEPTION 'church_member_proxies holds % real User.id value(s); convert them to User.subjectId before applying this migration', real_ids;
  END IF;

  SELECT count(*) INTO unresolved
  FROM "church_member_proxies" AS p
  WHERE NOT EXISTS (
    SELECT 1 FROM "User" AS u WHERE u."subjectId" = p."globalUserId"
  );

  IF unresolved > 0 THEN
    RAISE EXCEPTION 'church_member_proxies holds % value(s) that match no User.subjectId; resolve them before applying this migration', unresolved;
  END IF;
END
$$;

-- DropIndex
DROP INDEX "church_member_proxies_globalUserId_key";

-- AlterTable
ALTER TABLE "church_member_proxies" RENAME COLUMN "globalUserId" TO "subjectId";

-- CreateIndex
CREATE INDEX "church_member_proxies_subjectId_idx" ON "church_member_proxies"("subjectId");

-- CreateIndex
CREATE UNIQUE INDEX "church_member_proxies_churchId_subjectId_key" ON "church_member_proxies"("churchId", "subjectId");
