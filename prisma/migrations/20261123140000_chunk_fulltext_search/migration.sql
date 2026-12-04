-- A keyword index over passage text, so retrieval can find an exact phrase.
--
-- Vector search alone misses what it was never good at: a proper noun, a hymn
-- title, a preacher's name, "Ephesians 5:25". Those are the queries where a
-- member knows exactly what they are looking for, and where a nearest-
-- neighbour search returns something thematically close and useless.
--
-- GENERATED ALWAYS, not a trigger and not a column the writer fills. The
-- reasoning is the owner-derivation trigger's, carried one step further: the
-- app is not the only writer -- azure_functions/sermon_ingestion inserts
-- passages directly with its own role -- so a column maintained by convention
-- would be NULL in exactly the rows a search is expected to find. A trigger
-- would fix that. A generated column does better: Postgres refuses an INSERT
-- that supplies a value at all, so there is no way for any writer to store a
-- tsvector that disagrees with the content beside it.
--
-- The two-argument to_tsvector is required here, not a preference. The
-- one-argument form reads default_text_search_config at call time, which makes
-- it STABLE rather than IMMUTABLE, and Postgres refuses it in a generated
-- column. Naming 'english' also means the stored vector cannot change meaning
-- because a session or a later server set that GUC differently.
--
-- 'english' is a limitation worth stating plainly rather than hiding: it stems
-- and stop-words as English. A Yoruba or Spanish passage still gets indexed,
-- but gets English stemming applied to it, which is wrong without being
-- useless. Task 14 is where per-language configuration belongs; a column added
-- per language now, before anything measures whether it helps, would be a
-- schema commitment made on a guess.

ALTER TABLE "document_chunks"
  ADD COLUMN "contentSearch" tsvector
  GENERATED ALWAYS AS (to_tsvector('english', "content")) STORED;

-- GIN, not GiST: GIN is slower to update and much faster to search, and these
-- rows are written once at ingest and read on every question.
CREATE INDEX "document_chunks_content_search_idx"
  ON "document_chunks" USING GIN ("contentSearch");
