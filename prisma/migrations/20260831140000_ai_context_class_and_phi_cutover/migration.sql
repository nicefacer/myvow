-- CreateEnum
CREATE TYPE "AiContextClass" AS ENUM ('PERSONAL_SUPPORT', 'PROVIDER_WORKBENCH', 'BUSINESS_OPERATIONS');

-- (intentionally omitted) Prisma proposes dropping the DEFAULT on
-- "User"."subjectId" because @default(uuid()) is generated client-side.
-- The database-level gen_random_uuid() default is kept as a backstop so a
-- raw INSERT or a seed script can never create an account with no proxy
-- token, which would silently break the identity/clinical split.

-- AlterTable
ALTER TABLE "ai_chat_messages" ADD COLUMN     "encryptedContent" BYTEA,
ADD COLUMN     "encryptedStructured" BYTEA,
ADD COLUMN     "keyVersion" INTEGER NOT NULL DEFAULT 1,
ALTER COLUMN "content" DROP NOT NULL;

-- AlterTable
ALTER TABLE "ai_conversations" ADD COLUMN     "contextClass" "AiContextClass" NOT NULL DEFAULT 'PERSONAL_SUPPORT',
ADD COLUMN     "principalRoleAtCreation" "Role" NOT NULL DEFAULT 'MEMBER';

-- AlterTable
ALTER TABLE "covenant_case_profiles" ADD COLUMN     "consentAcknowledgedAt" TIMESTAMPTZ(6),
ADD COLUMN     "originContextClass" "AiContextClass" NOT NULL DEFAULT 'PERSONAL_SUPPORT',
ADD COLUMN     "subjectId" UUID;

-- CreateIndex
CREATE INDEX "ai_conversations_contextClass_updatedAt_idx" ON "ai_conversations"("contextClass", "updatedAt");

-- Classify existing threads from their owner's role rather than accepting the
-- column default, which would relabel every coach and staff thread as personal
-- support -- the precise mistake this migration exists to prevent.
UPDATE "ai_conversations" c SET
  "principalRoleAtCreation" = u."role",
  "contextClass" = (CASE
    WHEN u."role" = 'COACH' THEN 'PROVIDER_WORKBENCH'
    WHEN u."role" IN ('STAFF', 'ADMIN', 'SUPER_ADMIN', 'VOLUNTEER') THEN 'BUSINESS_OPERATIONS'
    ELSE 'PERSONAL_SUPPORT'
  END)::"AiContextClass"
FROM "User" u
WHERE u."id" = c."userId";

-- Mirror the proxy token onto existing case profiles.
UPDATE "covenant_case_profiles" c
SET "subjectId" = u."subjectId"
FROM "User" u
WHERE u."id" = c."userId" AND c."subjectId" IS NULL;



-- ===========================================================================
-- Liability enforcement for the shared assistant.
--
-- Everyone on the platform uses the same AI assistant: members, coaches,
-- staff, admins and ambassadors. Before this migration the chat route opened a
-- CovenantCaseProfile for *any* authenticated caller and populated it with 18
-- marriage-crisis assessment fields. That means a coach reasoning about a
-- client, or an admin smoke-testing the assistant, silently acquired a health
-- record about their own marriage -- built partly out of somebody else's
-- facts. The rules below make that unrepresentable rather than merely
-- discouraged.
-- ===========================================================================

-- A clinical case file may only ever originate from a PERSONAL_SUPPORT
-- conversation. A provider workbench thread or a business operations thread
-- cannot produce one, whatever the application code does.
CREATE OR REPLACE FUNCTION "case_profile_origin_must_be_personal"() RETURNS TRIGGER AS $$
BEGIN
  IF NEW."originContextClass" <> 'PERSONAL_SUPPORT' THEN
    RAISE EXCEPTION
      'refusing to open a clinical case profile from a % conversation', NEW."originContextClass"
      USING ERRCODE = 'integrity_constraint_violation',
            HINT = 'Only PERSONAL_SUPPORT threads may create clinical records.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "covenant_case_profiles_origin_guard"
  BEFORE INSERT OR UPDATE ON "covenant_case_profiles"
  FOR EACH ROW EXECUTE FUNCTION "case_profile_origin_must_be_personal"();

-- The proxy token on a case profile has to be the one belonging to its own
-- user. A mismatch would silently attach one person's clinical content to
-- another person's pseudonym, which is worse than having no pseudonym at all.
CREATE OR REPLACE FUNCTION "case_profile_subject_must_match_user"() RETURNS TRIGGER AS $$
DECLARE
  expected UUID;
BEGIN
  IF NEW."subjectId" IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT "subjectId" INTO expected FROM "User" WHERE "id" = NEW."userId";
  IF expected IS DISTINCT FROM NEW."subjectId" THEN
    RAISE EXCEPTION 'case profile subjectId does not belong to user %', NEW."userId"
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "covenant_case_profiles_subject_guard"
  BEFORE INSERT OR UPDATE ON "covenant_case_profiles"
  FOR EACH ROW EXECUTE FUNCTION "case_profile_subject_must_match_user"();

-- Members and guests hold no professional or business capacity, so their
-- threads can only be personal support. Marking a member's thread as
-- BUSINESS_OPERATIONS would quietly move it outside the protections that
-- attach to personal content -- an easy way to launder a clinical record into
-- an ordinary business one. Staff, coaches, admins and ambassadors may use any
-- class, because they genuinely act in more than one capacity: a coach is also
-- allowed to seek help for their own marriage, they just have to say so.
CREATE OR REPLACE FUNCTION "ai_conversation_context_matches_capacity"() RETURNS TRIGGER AS $$
BEGIN
  IF NEW."principalRoleAtCreation" IN ('MEMBER', 'GUEST')
     AND NEW."contextClass" <> 'PERSONAL_SUPPORT' THEN
    RAISE EXCEPTION
      'a % may only hold PERSONAL_SUPPORT threads, not %',
      NEW."principalRoleAtCreation", NEW."contextClass"
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "ai_conversations_capacity_guard"
  BEFORE INSERT OR UPDATE ON "ai_conversations"
  FOR EACH ROW EXECUTE FUNCTION "ai_conversation_context_matches_capacity"();

-- During the dual-read window a message may carry plaintext, ciphertext or
-- both, but never neither -- an empty row is a silently lost turn.
ALTER TABLE "ai_chat_messages"
  ADD CONSTRAINT "ai_chat_messages_content_present_check"
  CHECK ("content" IS NOT NULL OR "encryptedContent" IS NOT NULL);

-- Drives the encryption backfill sweep and, once it returns zero rows, proves
-- the dual-read window is over and "content" can be dropped.
CREATE INDEX "ai_chat_messages_pending_encryption_idx"
  ON "ai_chat_messages" ("id")
  WHERE "encryptedContent" IS NULL;

-- Case profiles that predate consent capture. Lets the ministry find and
-- remediate them rather than discovering them during diligence.
CREATE INDEX "covenant_case_profiles_unconsented_idx"
  ON "covenant_case_profiles" ("createdAt")
  WHERE "consentAcknowledgedAt" IS NULL;

COMMENT ON COLUMN "ai_conversations"."contextClass" IS
  'Legal character of the thread. PERSONAL_SUPPORT is the only class permitted to produce clinical artifacts (case profile, extracted facts, restoration plan).';
COMMENT ON COLUMN "ai_conversations"."principalRoleAtCreation" IS
  'Role snapshot at creation. Frozen so a later promotion or demotion cannot reclassify existing threads.';
COMMENT ON COLUMN "covenant_case_profiles"."consentAcknowledgedAt" IS
  'NULL means the profile predates consent capture and must not be treated as a consented clinical record.';
