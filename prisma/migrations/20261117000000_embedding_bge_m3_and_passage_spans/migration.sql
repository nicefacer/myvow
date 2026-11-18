-- Move sermon embeddings to BAAI/bge-m3, and record where each passage sits in
-- its transcript.
--
-- WHY THE WIDTH CHANGES. bge-small-en-v1.5 reads 512 tokens, which capped a
-- passage at roughly 375 tokens -- well under the 500-800 a sermon argument
-- needs, and small enough that a long point was always cut. bge-m3 reads 8192
-- and emits 1024 dimensions, so passages can be the size retrieval wants.
--
-- WHY THE ROWS GO. Changing the embedding model invalidates every stored
-- vector: a bge-small vector and a bge-m3 vector are not comparable, so the old
-- ones could not be searched against the new query vectors even if pgvector
-- would hold them, which at a different width it will not. sermon_chunks is a
-- derived index, not a source of truth -- sermons.encryptedTranscript is -- so
-- the rows are deleted and rebuilt by re-embedding each sermon. Deleting them
-- also means no row survives carrying a charStart/charEnd it never had, which
-- stitching would read as a real span and join text at the wrong offsets.
-- scriptureFindings go with them and are recomputed by the scan, which treats a
-- null scriptureCheckRevision as never checked.
--
-- AFTER THIS MIGRATION every READY sermon must be re-embedded before it is
-- searchable again. Until then searchSermons returns nothing for it, because it
-- requires embedding IS NOT NULL -- passages are missing rather than wrong,
-- which is the right way round.
--
-- The index is dropped first (it is bound to the old column) and recreated with
-- the SAME method and opclass it had -- ivfflat, vector_cosine_ops, lists = 100
-- -- so retrieval behaves as before at the new width; 1024 is inside ivfflat's
-- 2000-dimension limit. This DROP INDEX is deliberate and paired with a CREATE,
-- unlike the spurious one migrate diff emits, which stays stripped.
DROP INDEX IF EXISTS "sermon_chunks_embedding_idx";

DELETE FROM "sermon_chunks";

ALTER TABLE "sermon_chunks" DROP COLUMN "embedding";
ALTER TABLE "sermon_chunks" ADD COLUMN "embedding" vector(1024);

-- The table is empty, so these are NOT NULL without a default: every row
-- written from here on comes from the chunker and has a real span.
ALTER TABLE "sermon_chunks" ADD COLUMN "charStart" INTEGER NOT NULL;
ALTER TABLE "sermon_chunks" ADD COLUMN "charEnd" INTEGER NOT NULL;
ALTER TABLE "sermon_chunks" ADD COLUMN "continuesPrev" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "sermon_chunks" ADD COLUMN "continuesNext" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX "sermon_chunks_embedding_idx"
  ON "sermon_chunks" USING ivfflat ("embedding" vector_cosine_ops) WITH (lists = 100);
