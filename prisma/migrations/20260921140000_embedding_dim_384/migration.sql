-- Move sermon embeddings from vector(1536) (OpenAI text-embedding-3-small) to
-- vector(384) for the self-hosted BAAI/bge-small-en-v1.5 model. The table holds
-- no embeddings (a fresh corpus re-embeds through the self-hosted server), so
-- the column is dropped and recreated rather than converted in place, which
-- pgvector will not do across dimensions.
--
-- The index is dropped first (it is bound to the old column) and recreated with
-- the SAME method and opclass it had -- ivfflat, vector_cosine_ops, lists = 100
-- -- so retrieval behaves exactly as before at the new width. This DROP INDEX is
-- deliberate and paired with a CREATE, unlike the spurious one migrate diff
-- emits, which stays stripped.
DROP INDEX IF EXISTS "sermon_chunks_embedding_idx";

ALTER TABLE "sermon_chunks" DROP COLUMN "embedding";
ALTER TABLE "sermon_chunks" ADD COLUMN "embedding" vector(384);

CREATE INDEX "sermon_chunks_embedding_idx"
  ON "sermon_chunks" USING ivfflat ("embedding" vector_cosine_ops) WITH (lists = 100);
