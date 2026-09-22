-- Team shared workspace: reusable ChatRestore prompts, PRIVATE or shared with
-- a church. The spurious pgvector DROP INDEX from migrate diff is stripped.

-- CreateEnum
CREATE TYPE "SavedPromptScope" AS ENUM ('PRIVATE', 'CHURCH');


-- CreateTable
CREATE TABLE "saved_prompts" (
    "id" UUID NOT NULL,
    "authorUserId" TEXT NOT NULL,
    "churchId" UUID,
    "scope" "SavedPromptScope" NOT NULL DEFAULT 'PRIVATE',
    "title" VARCHAR(120) NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "saved_prompts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "saved_prompts_authorUserId_idx" ON "saved_prompts"("authorUserId");

-- CreateIndex
CREATE INDEX "saved_prompts_churchId_scope_idx" ON "saved_prompts"("churchId", "scope");

-- AddForeignKey
ALTER TABLE "saved_prompts" ADD CONSTRAINT "saved_prompts_authorUserId_fkey" FOREIGN KEY ("authorUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "saved_prompts" ADD CONSTRAINT "saved_prompts_churchId_fkey" FOREIGN KEY ("churchId") REFERENCES "churches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

