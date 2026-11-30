-- Replace the ivfflat index on sermon_chunks.embedding with HNSW.
--
-- ivfflat with lists = 100 searches only `ivfflat.probes` lists per query, and
-- probes is never set anywhere in this repository, so every query ran at the
-- default of 1: a scan of one cluster, roughly a hundredth of the corpus. HNSW
-- at its defaults searches far more of the corpus, which is a real improvement
-- for unfiltered ranking, and it needs no probes-style setting, so
-- searchSermons stays unchanged.
--
-- This does NOT fully lift the recall cap for per-church search. HNSW has its
-- own setting, hnsw.ef_search (default 40), and searchSermons is a filtered
-- query: it orders by embedding distance and filters on churchId, status,
-- takedownAt and embedding IS NOT NULL. Without pgvector 0.8 iterative scans,
-- an HNSW scan fetches about ef_search nearest neighbours across the whole
-- corpus and only then applies those filters, so a church holding a small
-- fraction of the corpus can get far fewer candidates than the reranker
-- expects, possibly none. ivfflat at probes = 1 had the same flaw, so this is
-- not a regression, but the gap is documented here rather than solved.
--
-- Follow-up: confirm the installed pgvector version. If it is 0.8 or later,
-- consider hnsw.iterative_scan, which can be set at database or role level and
-- so needs no per-query setting and no change to searchSermons. No such setting
-- is added here because it cannot be tested in this change.
--
-- The column is untouched; its width stays whatever EMBEDDING_DIMENSIONS made
-- it (vector(384) today). The opclass stays vector_cosine_ops, so stored and
-- query vectors are compared exactly as before. HNSW build parameters are left
-- at their defaults (m = 16, ef_construction = 64), which suits this corpus
-- size.
--
-- Deploy cost: DROP INDEX takes an ACCESS EXCLUSIVE lock and the rebuild is not
-- concurrent, so reads and writes on sermon_chunks block for the duration.
--
-- This DROP INDEX is deliberate and paired with the CREATE below, unlike the
-- spurious one migrate diff emits, which stays stripped.
DROP INDEX IF EXISTS "sermon_chunks_embedding_idx";

CREATE INDEX "sermon_chunks_embedding_idx"
  ON "sermon_chunks" USING hnsw ("embedding" vector_cosine_ops);
