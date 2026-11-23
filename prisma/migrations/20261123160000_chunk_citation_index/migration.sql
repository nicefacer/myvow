-- The citations a passage legitimately carries, as an exact index.
--
-- "What has been taught on Ephesians 5:25" is a lookup, not a guess. Neither
-- existing arm answers it well: the vector arm returns passages that are
-- thematically about marriage, and the keyword arm matches the tokens
-- "ephesians", "5" and "25" wherever they fall, so Ephesians 5 verse 2 and a
-- sermon mentioning 25 people both qualify. A reference is structured data and
-- deserves to be matched as such.
--
-- NOT derived from scriptureFindings, which is what it first looked like it
-- could be. That column records only FAILURES -- misquotes, references to
-- books that do not exist, citations that would not resolve -- so an index
-- built from it would retrieve precisely the passages whose scripture was
-- removed. Searching for Ephesians 5:25 would return the sermons that got it
-- wrong and none of the ones that got it right.
--
-- So this is written from the citations that survive screening: parsed from
-- the passage with its unverifiable sentences already cut, under that
-- library's own canon. Two consequences worth stating, both intended:
--
--   * A passage whose Ephesians 5:25 was cut for misquoting it is not
--     retrievable by that citation. The sentence is not in the text a member
--     would be shown, so it should not be findable by what it said.
--   * A Catholic library's Sirach citation is indexed; a Protestant library's
--     is not, because for that library Sirach is not a book. The same passage
--     uploaded to two libraries indexes differently, which is what reading a
--     different canon means.
--
-- Plain text[] and not a generated column: citations cannot be parsed in SQL.
-- It is written by checkSermonScripture, which already runs at ingest and in
-- the sweep -- so bumping SCRIPTURE_CHECK_REVISION to 3 is what backfills
-- every row already in the table, and no separate backfill exists to be
-- forgotten or run twice.

ALTER TABLE "document_chunks"
  ADD COLUMN "citations" text[] NOT NULL DEFAULT '{}';

-- GIN with array_ops, for the overlap operator (&&) the citation arm uses.
CREATE INDEX "document_chunks_citations_idx"
  ON "document_chunks" USING GIN ("citations");
