-- Replace the ivfflat index on sermon_chunks.embedding with HNSW.
--
-- ivfflat with lists = 100 searches only `ivfflat.probes` lists per query, and
-- probes is never set anywhere in this repository, so every query ran at the
-- default of 1: a scan of one cluster, roughly a hundredth of the corpus. The
-- first retrieval stage could therefore never hand the reranker more than that
-- slice, which capped recall for everything downstream. HNSW has far better
-- recall at its defaults and needs no per-query session setting, so
-- searchSermons stays unchanged (no SET LOCAL, no wrapping transaction).
--
-- The column is untouched; its width stays whatever EMBEDDING_DIMENSIONS made
-- it (vector(384) today). The opclass stays vector_cosine_ops, so stored and
-- query vectors are compared exactly as before.
--
-- This DROP INDEX is deliberate and paired with the CREATE below, unlike the
-- spurious one migrate diff emits, which stays stripped.
DROP INDEX IF EXISTS "sermon_chunks_embedding_idx";

CREATE INDEX "sermon_chunks_embedding_idx"
  ON "sermon_chunks" USING hnsw ("embedding" vector_cosine_ops);
