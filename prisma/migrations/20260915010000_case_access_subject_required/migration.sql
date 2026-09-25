-- Two corrections to the reveal ledger created in 20260914020000_case_access_log.
--
-- 1. "subjectId" becomes NOT NULL.
--
-- The column was nullable because the code filling it read
-- covenant_case_profiles."subjectId", which is a mirror of "User"."subjectId"
-- and is itself nullable for profiles written before the mirror existed. That
-- made a null pseudonym look like an unavoidable fact about old cases. It is
-- not: "User"."subjectId" is generated for every user and is NOT NULL, and the
-- reveal reaches it through the relation the case profile already declares.
--
-- Why it matters that the column is never null: case_access_events_subjectId_
-- createdAt_idx exists to answer "every time anybody was told who this member
-- is". A row with a null pseudonym is not returned by that query. So the
-- accounting would have been complete only for members who happened to have
-- been mirrored, would have silently omitted the rest, and nothing anywhere
-- would have failed while it did. A log that quietly under-reports is worse
-- than no log, because it is believed.
--
-- 2. The stated-reason CHECK stops trimming ASCII spaces only.
--
-- See the comment above the constraint below.
--
-- The diff prisma generated for this migration also emitted
-- `DROP INDEX "sermon_chunks_embedding_idx";`. It was removed by hand: that is
-- a pgvector index, invisible to schema.prisma, so every diff proposes dropping
-- it. Leaving the line in would drop a real index on deploy.

-- Backfill before the constraint, not after a failure.
--
-- Every existing row names a review, every review names a case profile, and
-- every case profile names a user who has a pseudonym -- all three foreign keys
-- are required -- so this recovers the correct value for any row written while
-- the mirror was empty. It is not a default or a placeholder: it is the same
-- pseudonym the row should have carried, which is why backfilling is honest
-- here and would not be for, say, a missing reason.
UPDATE "case_access_events" AS e
SET "subjectId" = u."subjectId"
FROM "human_reviews" AS r
JOIN "covenant_case_profiles" AS p ON p."id" = r."caseProfileId"
JOIN "User" AS u ON u."id" = p."userId"
WHERE e."reviewId" = r."id"
  AND e."subjectId" IS NULL;

-- AlterTable
ALTER TABLE "case_access_events" ALTER COLUMN "subjectId" SET NOT NULL;


-- The stated reason, measured the way the application measures it.
--
-- The original constraint was `length(btrim("reason")) >= 10`. btrim with no
-- second argument strips the ASCII space and nothing else, so twelve tabs,
-- twelve non-breaking spaces, or twelve ideographic spaces all satisfied a
-- floor whose entire purpose is to refuse padding. The route never let those
-- through, because JS `.trim()` removes all of them -- but this constraint is
-- not here to double-check the route. It is here for the callers that do not go
-- through the route at all: a script, a psql session, an endpoint added next
-- year. Those are exactly the callers a space-only trim does not stop.
--
-- The character set below is the set `String.prototype.trim` removes, spelled
-- out by codepoint so the two layers cannot disagree and so that reading this
-- does not require knowing what a locale considers whitespace:
--
--   9, 10, 11, 12, 13   tab, line feed, vertical tab, form feed, carriage return
--   32                  space
--   160                 no-break space
--   5760                ogham space mark
--   8192-8202           en quad through hair space
--   8232, 8233          line separator, paragraph separator
--   8239                narrow no-break space
--   8287                medium mathematical space
--   12288               ideographic space
--   65279               zero width no-break space (byte order mark)
--
-- Written as chr() calls joined with ||, both of which are IMMUTABLE and so are
-- legal in a CHECK, and both of which keep this file plain ASCII -- a literal
-- non-breaking space in a migration is invisible in review and survives a copy
-- and paste as something else.
--
-- Deliberately a trim and not "strip all whitespace": the floor counts the
-- reason a reviewer actually wrote, and "three words here" is a shorter string
-- with its spaces removed. Matching `.trim()` exactly is what guarantees a
-- reason the route accepts is never one the database then rejects as a 500.
ALTER TABLE "case_access_events"
  DROP CONSTRAINT "case_access_events_reason_stated";

ALTER TABLE "case_access_events"
  ADD CONSTRAINT "case_access_events_reason_stated"
  CHECK (
    length(
      btrim(
        "reason",
        chr(9) || chr(10) || chr(11) || chr(12) || chr(13) || chr(32) ||
        chr(160) || chr(5760) ||
        chr(8192) || chr(8193) || chr(8194) || chr(8195) || chr(8196) ||
        chr(8197) || chr(8198) || chr(8199) || chr(8200) || chr(8201) ||
        chr(8202) ||
        chr(8232) || chr(8233) || chr(8239) || chr(8287) ||
        chr(12288) || chr(65279)
      )
    ) >= 10
  );
