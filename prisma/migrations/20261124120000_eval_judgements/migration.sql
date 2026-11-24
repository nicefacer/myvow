-- Real questions, judged by the people who know the answers.
--
-- The acceptance bar needs a question set with known-good passages, and
-- docs/knowledge-platform-eval.md explains why nobody inside this repository
-- can author one: a set written by whoever built the retrieval measures how
-- well retrieval finds passages that person chose, which is a number that only
-- goes up.
--
-- The way out is not to ask anyone to author questions. Members ask real ones
-- every turn, and judging is far cheaper than authoring -- "which of these
-- passages answers this?" is twenty seconds, while writing a question and
-- hunting its reference passages is minutes. So questions are captured from
-- real turns and a library's own leaders mark which passages answer them.
--
-- Three things this schema is careful about.
--
-- CONSENT is evidence, not a flag. The exact wording the member agreed to, its
-- hash and the moment are stored, the same shape training_subscriptions uses,
-- because "they agreed" is unprovable the moment the wording changes.
-- Withdrawal purges the questions already captured -- the same rule rights
-- grants follow, for the same reason: consent that cannot be taken back is not
-- consent.
--
-- IDENTITY is pseudonymous. Questions key off subjectId, the proxy token every
-- clinical record already uses, so the table can be read without carrying
-- identity. It is stored at all only so withdrawal can find what to purge, and
-- the judging queue never selects it.
--
-- TENANCY is enforced here rather than in the route. A judgement names a
-- passage and belongs to a question, and the two must concern the same
-- library: without that, a leader of one library could record a judgement
-- against another's passage, which would both leak and corrupt the set. A
-- trigger checks it, for the reason every other invariant in this schema is a
-- trigger -- the app is not the only writer, and a rule living in TypeScript
-- does not apply to anything else that connects.

CREATE TABLE "eval_consents" (
  "subjectId"   uuid PRIMARY KEY,
  "termsText"   text NOT NULL,
  "termsSha256" varchar(64) NOT NULL,
  "consentedAt" timestamptz(6) NOT NULL,
  "withdrawnAt" timestamptz(6)
);

CREATE TABLE "eval_questions" (
  "id"           uuid PRIMARY KEY,
  "ownerId"      uuid NOT NULL,
  "subjectId"    uuid NOT NULL,
  "questionText" text NOT NULL,
  "capturedAt"   timestamptz(6) NOT NULL DEFAULT now(),

  -- A blank question is not a question, and would sit in the queue forever
  -- being skipped.
  CONSTRAINT "eval_questions_text_not_blank" CHECK (btrim("questionText") <> '')
);

CREATE INDEX "eval_questions_owner_captured_idx" ON "eval_questions" ("ownerId", "capturedAt");
-- Withdrawal reads by subject, so it must not be a sequential scan over every
-- question ever captured.
CREATE INDEX "eval_questions_subject_idx" ON "eval_questions" ("subjectId");

CREATE TABLE "eval_judgements" (
  "id"             uuid PRIMARY KEY,
  "questionId"     uuid NOT NULL,

  -- documentId:ordinal, which is the passage identity the harness uses.
  -- Deliberately not the chunk's own id: re-embedding replaces chunk rows, so
  -- judgements keyed on chunk id would be silently discarded by an ordinary
  -- re-index, while a document's ordinal survives it.
  "passageKey"     text NOT NULL,
  -- Carried separately so a takedown cascades. A judgement about a passage of
  -- a withdrawn document is a derivative of it, and the rights rules say
  -- derivatives go.
  "documentId"     uuid NOT NULL,

  "relevant"       boolean NOT NULL,
  "judgedByUserId" text NOT NULL,
  "judgedAt"       timestamptz(6) NOT NULL DEFAULT now(),

  -- One verdict per passage per question. A second one is a correction, so it
  -- updates rather than appending a row that disagrees with its neighbour.
  CONSTRAINT "eval_judgements_one_per_passage" UNIQUE ("questionId", "passageKey")
);

CREATE INDEX "eval_judgements_question_idx" ON "eval_judgements" ("questionId");
CREATE INDEX "eval_judgements_document_idx" ON "eval_judgements" ("documentId");

ALTER TABLE "eval_questions" ADD CONSTRAINT "eval_questions_ownerId_fkey"
  FOREIGN KEY ("ownerId") REFERENCES "knowledge_owners"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "eval_judgements" ADD CONSTRAINT "eval_judgements_questionId_fkey"
  FOREIGN KEY ("questionId") REFERENCES "eval_questions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Cascade, not restrict: a judgement about a withdrawn document's passage is a
-- derivative of that document, and the rights rules say derivatives go.
ALTER TABLE "eval_judgements" ADD CONSTRAINT "eval_judgements_documentId_fkey"
  FOREIGN KEY ("documentId") REFERENCES "knowledge_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Restrict, unlike the others: a judgement whose judge has been deleted is a
-- verdict nobody is accountable for, which is worse than keeping the account.
ALTER TABLE "eval_judgements" ADD CONSTRAINT "eval_judgements_judgedByUserId_fkey"
  FOREIGN KEY ("judgedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- A judgement's document and its question must belong to the same library.
CREATE OR REPLACE FUNCTION "eval_judgement_same_owner"() RETURNS trigger AS $$
DECLARE
  question_owner uuid;
  document_owner uuid;
BEGIN
  SELECT "ownerId" INTO question_owner FROM "eval_questions" WHERE "id" = NEW."questionId";
  SELECT "ownerId" INTO document_owner FROM "knowledge_documents" WHERE "id" = NEW."documentId";

  IF question_owner IS DISTINCT FROM document_owner THEN
    RAISE EXCEPTION
      'eval judgement crosses libraries: question belongs to %, document to %',
      question_owner, document_owner;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "eval_judgements_same_owner"
  BEFORE INSERT OR UPDATE ON "eval_judgements"
  FOR EACH ROW EXECUTE FUNCTION "eval_judgement_same_owner"();
