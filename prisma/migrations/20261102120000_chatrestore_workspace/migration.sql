-- ChatRestore workspace: Projects, Collections and Connectors.
--
-- Why this exists: the workspace sidebar announced six surfaces and served
-- none of them. Three of the six keep state and are created here. The other
-- three (Images, Vibe Koda, Plan) keep none yet -- their weights are still in
-- training, and a table shaped around output nobody has seen would be a guess
-- this file would have to live with.
--
-- All three are owner-only and RLS-enforced, matching ai_conversations beside
-- them (20260925120000_postgres_rls_phase1). None is a clinical record, so all
-- three key on "User" directly rather than through subjectId. The exception is
-- what a collection ITEM holds, which is lifted out of a counseling
-- conversation and is therefore sealed with the same envelope as a chat
-- message: encryptedBody is BYTEA and the title, the member's own label, stays
-- readable so the library can be listed without a key.

-- CreateEnum
CREATE TYPE "ChatRestoreSavedKind" AS ENUM ('SCRIPTURE', 'PRAYER', 'GUIDANCE', 'ASSIGNMENT', 'NOTE');

-- CreateTable
CREATE TABLE "chatrestore_projects" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "color" TEXT NOT NULL DEFAULT 'rose',
    "archivedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "chatrestore_projects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "chatrestore_collections" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "chatrestore_collections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "chatrestore_collection_items" (
    "id" TEXT NOT NULL,
    "collectionId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" "ChatRestoreSavedKind" NOT NULL DEFAULT 'NOTE',
    "title" TEXT NOT NULL,
    "encryptedBody" BYTEA,
    "keyVersion" INTEGER NOT NULL DEFAULT 2,
    "sourceConversationId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "chatrestore_collection_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "chatrestore_connectors" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "connectedAt" TIMESTAMPTZ(6),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "chatrestore_connectors_pkey" PRIMARY KEY ("id")
);

-- AlterTable: a conversation may be filed under a project.
ALTER TABLE "ai_conversations" ADD COLUMN "projectId" TEXT;

-- CreateIndex
CREATE INDEX "chatrestore_projects_userId_updatedAt_idx" ON "chatrestore_projects"("userId", "updatedAt");
CREATE INDEX "chatrestore_collections_userId_updatedAt_idx" ON "chatrestore_collections"("userId", "updatedAt");
CREATE INDEX "chatrestore_collection_items_collectionId_createdAt_idx" ON "chatrestore_collection_items"("collectionId", "createdAt");
CREATE INDEX "chatrestore_collection_items_userId_createdAt_idx" ON "chatrestore_collection_items"("userId", "createdAt");
CREATE UNIQUE INDEX "chatrestore_connectors_userId_key_key" ON "chatrestore_connectors"("userId", "key");
CREATE INDEX "ai_conversations_projectId_updatedAt_idx" ON "ai_conversations"("projectId", "updatedAt");

-- AddForeignKey
ALTER TABLE "chatrestore_projects" ADD CONSTRAINT "chatrestore_projects_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "chatrestore_collections" ADD CONSTRAINT "chatrestore_collections_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "chatrestore_collection_items" ADD CONSTRAINT "chatrestore_collection_items_collectionId_fkey" FOREIGN KEY ("collectionId") REFERENCES "chatrestore_collections"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "chatrestore_connectors" ADD CONSTRAINT "chatrestore_connectors_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- SetNull, not Cascade: deleting a project must unfile its threads, never
-- delete the conversations a member kept inside it.
ALTER TABLE "ai_conversations" ADD CONSTRAINT "ai_conversations_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "chatrestore_projects"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- A collection item's denormalised owner must agree with its collection's.
-- Written by hand because prisma/schema.prisma cannot express it, and without
-- it the owner column the RLS policy below trusts could drift from the parent
-- row -- which would make the policy enforce the wrong answer rather than no
-- answer, the failure mode that is hardest to notice.
CREATE OR REPLACE FUNCTION chatrestore_collection_item_owner_matches()
RETURNS TRIGGER AS $fn$
BEGIN
  IF NEW."userId" IS DISTINCT FROM (
    SELECT c."userId" FROM "chatrestore_collections" c WHERE c."id" = NEW."collectionId"
  ) THEN
    RAISE EXCEPTION 'chatrestore_collection_items.userId must match its collection owner';
  END IF;
  RETURN NEW;
END;
$fn$ LANGUAGE plpgsql;

CREATE TRIGGER chatrestore_collection_items_owner_guard
  BEFORE INSERT OR UPDATE ON "chatrestore_collection_items"
  FOR EACH ROW EXECUTE FUNCTION chatrestore_collection_item_owner_matches();

-- A conversation may only be filed under a project its own owner holds.
-- Same reasoning: expressible only as raw SQL, and the thing it prevents is
-- one member's thread appearing inside another member's folder.
CREATE OR REPLACE FUNCTION chatrestore_conversation_project_owner_matches()
RETURNS TRIGGER AS $fn$
BEGIN
  IF NEW."projectId" IS NOT NULL AND NEW."userId" IS DISTINCT FROM (
    SELECT p."userId" FROM "chatrestore_projects" p WHERE p."id" = NEW."projectId"
  ) THEN
    RAISE EXCEPTION 'ai_conversations.projectId must belong to the same user';
  END IF;
  RETURN NEW;
END;
$fn$ LANGUAGE plpgsql;

CREATE TRIGGER ai_conversations_project_owner_guard
  BEFORE INSERT OR UPDATE ON "ai_conversations"
  FOR EACH ROW EXECUTE FUNCTION chatrestore_conversation_project_owner_matches();

-- Row level security: strictly owner-only, the same shape as journal_entries
-- and ai_conversations. Read and written through withRls (src/lib/rls.ts).
ALTER TABLE "chatrestore_projects" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "chatrestore_projects" FORCE ROW LEVEL SECURITY;
CREATE POLICY chatrestore_projects_owner ON "chatrestore_projects"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

ALTER TABLE "chatrestore_collections" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "chatrestore_collections" FORCE ROW LEVEL SECURITY;
CREATE POLICY chatrestore_collections_owner ON "chatrestore_collections"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

ALTER TABLE "chatrestore_collection_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "chatrestore_collection_items" FORCE ROW LEVEL SECURITY;
CREATE POLICY chatrestore_collection_items_owner ON "chatrestore_collection_items"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

ALTER TABLE "chatrestore_connectors" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "chatrestore_connectors" FORCE ROW LEVEL SECURITY;
CREATE POLICY chatrestore_connectors_owner ON "chatrestore_connectors"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

-- The RLS slice set ALTER DEFAULT PRIVILEGES for myvow_app, which covers
-- tables created later by the same role -- and only by that role. Granting
-- explicitly costs nothing, is idempotent, and means these four tables are
-- reachable by the restricted runtime role even if a future deploy runs
-- migrations as a different owner. Without it the symptom is a permission
-- error from inside withRls, which reads as an RLS failure and is not one.
DO $grants$
BEGIN
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'myvow_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON "chatrestore_projects" TO myvow_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON "chatrestore_collections" TO myvow_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON "chatrestore_collection_items" TO myvow_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON "chatrestore_connectors" TO myvow_app;
  END IF;
END
$grants$;
