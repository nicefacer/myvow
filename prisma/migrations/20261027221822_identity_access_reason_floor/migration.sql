-- identity_access_events stops trimming ASCII spaces only.
--
-- Hand-written: a CHECK written in raw SQL is not expressible in
-- schema.prisma, so the diff for this migration was empty (bar the pgvector
-- DROP INDEX line every diff emits, which was stripped).
--
-- This is the correction 20260915010000_case_access_subject_required made to
-- case_access_events, applied to its sibling. The constraint here was still the
-- original
--
--   CHECK (length(btrim("reason")) >= 10)
--
-- and btrim with no second argument strips the ASCII space and nothing else, so
-- ten tabs, ten no-break spaces or ten ideographic spaces satisfied a floor
-- whose entire purpose is to refuse padding -- and a reason pasted out of a
-- document arrives as no-break spaces.
--
-- Worth being exact about how this happened, because it was not drift.
-- identity_access_events was created on 20260923000000, eight days AFTER
-- 20260915010000 raised this floor on case_access_events, and it copied the
-- version from before that fix -- while its comment claimed "the same floor
-- case_access_events enforces", which was already false on the day it was
-- written. A fix applied to one table and a sibling built from the unfixed
-- original is the same failure the TRUNCATE guards in 20261027154735 and
-- 20261027214040 were about, reached from the other direction. That comment has
-- been corrected to say what the floor is rather than whose it matches.
--
-- The route is not the hole. src/lib/identity-reveal.ts trims in JS before
-- measuring, and `.trim()` removes all of these. This constraint exists for the
-- callers that never reach the route -- a script, a psql session, an endpoint
-- added next year -- and for those it was checking almost nothing. The two
-- reveal logs are read by the same investigation, so a reason that would be
-- refused in one and admitted in the other is a difference with no justification
-- behind it.
--
-- The character set is the set String.prototype.trim removes, spelled out by
-- codepoint exactly as 20260915010000 and
-- 20260916200000_review_claim_events spell it. See the first of those for the
-- codepoint-by-codepoint account of what each one is and why chr() and || are
-- used rather than literal characters: both are IMMUTABLE and so legal in a
-- CHECK, and both keep this file plain ASCII, where a literal no-break space
-- would be invisible in review.
--
-- Deliberately a trim and not "strip all whitespace": the floor counts the
-- reason a staff member actually wrote, and "three words here" is a shorter
-- string with its spaces removed. Matching `.trim()` exactly is what keeps a
-- reason the route accepted from coming back as a 500 from the database.
--
-- ONE THING TO KNOW BEFORE THIS RUNS ANYWHERE ELSE
--
-- ADD CONSTRAINT validates every existing row, and this table is append-only by
-- trigger: a row that violates the tightened floor could not be corrected or
-- removed afterwards, because both the UPDATE and the DELETE would be refused.
-- There would be no way forward but to drop the guard, which is the one act
-- these tables exist to make conspicuous. So the rows were counted first --
-- byhigm (1 row) and myvow_test (5) each have none that this would reject --
-- and anywhere else this is deployed, the same count is worth running before
-- the migration rather than after it fails:
--
--   SELECT count(*) FROM "identity_access_events"
--   WHERE length(btrim("reason", <the set below>)) < 10;
--
-- No backfill is offered for the same reason 20260915010000 gives for the
-- reason column: a pseudonym can be recovered from elsewhere and honestly
-- restored, but nobody can supply the reason a staff member failed to state.

ALTER TABLE "identity_access_events"
  DROP CONSTRAINT "identity_access_events_reason_stated";

ALTER TABLE "identity_access_events"
  ADD CONSTRAINT "identity_access_events_reason_stated"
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
