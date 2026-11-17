-- ownerId on sermons and sermon_chunks.
--
-- Additive. Nothing reads these columns yet; churchId stays exactly as it is
-- and retrieval still filters on it. A later migration moves retrieval across
-- and a later one again drops churchId, so a rollback between them loses
-- nothing.
--
-- sermon_chunks.ownerId is denormalised for the same reason churchId is: the
-- tenancy filter must not depend on a join being written correctly at a call
-- site. But denormalisation has to be maintained by whoever inserts, and the
-- app is not the only writer -- azure_functions/sermon_ingestion inserts
-- passages directly, from outside the app, with its own database role. A
-- column it does not know about would be NULL in exactly the rows the filter
-- protects.
--
-- So ownerId is derived by a trigger rather than supplied. Any writer gets it
-- right, including one written after this migration by someone who never read
-- it, and no writer can place a chunk under an owner that is not its sermon's.

-- AlterTable
ALTER TABLE "sermons" ADD COLUMN "ownerId" UUID;
ALTER TABLE "sermon_chunks" ADD COLUMN "ownerId" UUID;

-- Backfill from the owner each church was given in 20261117120000.
UPDATE "sermons" s
SET "ownerId" = o."id"
FROM "knowledge_owners" o
WHERE o."churchId" = s."churchId" AND s."ownerId" IS NULL;

UPDATE "sermon_chunks" c
SET "ownerId" = o."id"
FROM "knowledge_owners" o
WHERE o."churchId" = c."churchId" AND c."ownerId" IS NULL;

-- A row left without an owner would, once retrieval moves to ownerId, vanish
-- from its own church's results and look like an empty library rather than an
-- error. Refuse to constrain a partial backfill.
DO $$
DECLARE orphan_sermons BIGINT; orphan_chunks BIGINT;
BEGIN
  SELECT count(*) INTO orphan_sermons FROM "sermons" WHERE "ownerId" IS NULL;
  SELECT count(*) INTO orphan_chunks  FROM "sermon_chunks" WHERE "ownerId" IS NULL;

  IF orphan_sermons > 0 OR orphan_chunks > 0 THEN
    RAISE EXCEPTION
      'ownerId backfill incomplete: % sermon(s) and % chunk(s) have no owner',
      orphan_sermons, orphan_chunks;
  END IF;
END $$;

ALTER TABLE "sermons" ALTER COLUMN "ownerId" SET NOT NULL;
ALTER TABLE "sermon_chunks" ALTER COLUMN "ownerId" SET NOT NULL;

-- AddForeignKey
ALTER TABLE "sermons" ADD CONSTRAINT "sermons_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "knowledge_owners"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "sermon_chunks" ADD CONSTRAINT "sermon_chunks_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "knowledge_owners"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateIndex
-- Not CONCURRENTLY: prisma migrate runs each migration inside a transaction,
-- and CREATE INDEX CONCURRENTLY cannot run in one. On a large sermon_chunks
-- this statement takes a write lock for its duration; build it concurrently by
-- hand first if that ever matters, and this becomes a no-op.
CREATE INDEX "sermon_chunks_ownerId_idx" ON "sermon_chunks"("ownerId");
CREATE INDEX "sermons_ownerId_status_idx" ON "sermons"("ownerId", "status");

-- A chunk's owner is its sermon's owner. Always.
--
-- SECURITY INVOKER (the default) deliberately: the Function's role must be
-- granted SELECT on sermons."ownerId" for this to run, which is visible in
-- docs/sermon-ingestion.md rather than hidden behind a definer's rights.
--
-- The invariant is chunk.ownerId = its sermon's ownerId, always. The trigger
-- keeps it by deriving, and raises only when a caller ASKED for a different
-- owner -- which is a cross-tenant write, and silently correcting it would
-- hide the bug that produced it.
--
-- "Asked for" is the distinction that matters, and on an UPDATE it is
-- recoverable: a value the caller set differs from OLD."ownerId", whereas one
-- merely carried along by an UPDATE of some other column equals it. So
-- re-pointing a chunk at another sermon moves its owner (the caller changed
-- sermonId, not ownerId), while naming another library's owner outright is
-- refused.
CREATE OR REPLACE FUNCTION "sermon_chunk_owner_from_sermon"() RETURNS TRIGGER AS $$
DECLARE
  sermon_owner UUID;
  owner_was_set BOOLEAN;
BEGIN
  SELECT s."ownerId" INTO sermon_owner FROM "sermons" s WHERE s."id" = NEW."sermonId";

  IF sermon_owner IS NULL THEN
    RAISE EXCEPTION 'sermon % has no ownerId; refusing to write a chunk with no owner', NEW."sermonId";
  END IF;

  owner_was_set := NEW."ownerId" IS NOT NULL
    AND (TG_OP = 'INSERT' OR NEW."ownerId" IS DISTINCT FROM OLD."ownerId");

  IF owner_was_set AND NEW."ownerId" <> sermon_owner THEN
    RAISE EXCEPTION
      'chunk ownerId % does not match sermon % owner %',
      NEW."ownerId", NEW."sermonId", sermon_owner;
  END IF;

  NEW."ownerId" := sermon_owner;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "sermon_chunks_owner_derived"
BEFORE INSERT OR UPDATE OF "sermonId", "ownerId" ON "sermon_chunks"
FOR EACH ROW EXECUTE FUNCTION "sermon_chunk_owner_from_sermon"();
