-- The sermon-backed refusal message, after sermons became knowledge_documents.
--
-- 20261118120000_theological_source_comparison created
-- source_passages_refuse_sermon_backed, whose exception text names
-- sermon_chunks as the place a published sermon's passages live.
-- 20261122140000_rename_to_knowledge_documents then renamed that table to
-- document_chunks. A function body is stored as text, so the rename left this
-- message pointing at a table that no longer exists.
--
-- Nothing is broken by it: the function reads theological_sources and nothing
-- else, so it still refuses exactly the rows it always refused. What goes
-- wrong is slower -- somebody hits the error, goes looking for sermon_chunks,
-- and finds no such table. The same reasoning the rename migration gave for
-- rebuilding its own trigger applies to this one, which that migration could
-- not have known about.
--
-- CREATE OR REPLACE on the function alone. The trigger keeps pointing at it,
-- so it is not recreated, and no row is read or written by this migration.
CREATE OR REPLACE FUNCTION "source_passages_refuse_sermon_backed"()
RETURNS TRIGGER AS $$
DECLARE
  backing UUID;
BEGIN
  SELECT "sermonId" INTO backing
    FROM "theological_sources"
   WHERE "id" = NEW."sourceId";

  IF backing IS NOT NULL THEN
    RAISE EXCEPTION
      'source_passages: source % is backed by sermon %; its passages are document_chunks rows, not source_passages rows',
      NEW."sourceId", backing;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
