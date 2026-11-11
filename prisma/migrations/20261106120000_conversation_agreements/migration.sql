-- ChatRestore conversation agreements.
--
-- Why this exists: the owner's rule (2026-11-06) is that every agreement a
-- member makes in a conversation -- to try a step, that a fact is right, to be
-- handed to a person, that something helped -- is filed with a reference staff
-- can quote later, and that the member is never shown that reference.
--
-- Owner-only and RLS-enforced, the same shape as ai_conversations and
-- chatrestore_collection_items. The summary is lifted out of a counseling
-- conversation, so it is sealed (BYTEA) with the same envelope as a chat
-- message. conversationId is deliberately not a foreign key: a thread can be
-- deleted or panic-closed, and the record of what was agreed must not cascade
-- away with it. Account deletion removes these rows explicitly
-- (src/lib/account-deletion.ts).

-- CreateTable
CREATE TABLE "conversation_agreements" (
    "id" TEXT NOT NULL,
    "referenceCode" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "conversationId" TEXT,
    "kind" TEXT NOT NULL,
    "encryptedSummary" BYTEA NOT NULL,
    "keyVersion" INTEGER NOT NULL DEFAULT 2,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "conversation_agreements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "conversation_agreements_referenceCode_key" ON "conversation_agreements"("referenceCode");
CREATE INDEX "conversation_agreements_userId_createdAt_idx" ON "conversation_agreements"("userId", "createdAt");
CREATE INDEX "conversation_agreements_conversationId_createdAt_idx" ON "conversation_agreements"("conversationId", "createdAt");

-- AddForeignKey
ALTER TABLE "conversation_agreements" ADD CONSTRAINT "conversation_agreements_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Written by hand: schema.prisma cannot express either. The kinds mirror
-- AGREEMENT_KINDS in src/lib/covenant-response-schema.ts, and the reference
-- format mirrors newAgreementReference in src/lib/chatrestore/agreements.ts,
-- so a row written any other way fails here instead of being filed wrong.
ALTER TABLE "conversation_agreements" ADD CONSTRAINT "conversation_agreements_kind_check"
  CHECK ("kind" IN ('next_step', 'assignment', 'fact_confirmed', 'handoff_consent', 'guidance_helped'));
ALTER TABLE "conversation_agreements" ADD CONSTRAINT "conversation_agreements_reference_check"
  CHECK ("referenceCode" ~ '^AGR-[A-Z2-7]{4}-[A-Z2-7]{4}-[A-Z2-7]{4}$');

-- Row level security: strictly owner-only. The chat route writes through the
-- elevated client, as it does for ai_chat_messages; the member's own data
-- export reads through withRls (src/lib/rls.ts).
ALTER TABLE "conversation_agreements" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "conversation_agreements" FORCE ROW LEVEL SECURITY;
CREATE POLICY conversation_agreements_owner ON "conversation_agreements"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

DO $grants$
BEGIN
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'myvow_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON "conversation_agreements" TO myvow_app;
  END IF;
END
$grants$;
