-- The knowledge-library tenancy spine.
--
-- Until now a library belonged to a church and the tenancy filter was
-- sermon_chunks.churchId. Libraries are being opened to institutions (a
-- seminary, a denominational body, a ministry) and to individuals, so the
-- filter needs one column with one meaning rather than three nullable ones
-- that every call site would have to combine correctly.
--
-- KnowledgeOwner is that column's referent. Exactly one of churchId,
-- institutionId and userId is set, and it must agree with kind. That is
-- enforced by a CHECK constraint rather than by a write path, because every
-- retrieval filter in the subsystem trusts this row: a row with two subjects
-- would make "whose library is this" ambiguous at the exact point the answer
-- is a security boundary.
--
-- This migration is additive. It creates the spine and gives every existing
-- church an owner. Nothing reads ownerId yet; sermons and sermon_chunks keep
-- churchId untouched, and a later migration moves retrieval across.

-- CreateEnum
CREATE TYPE "KnowledgeOwnerKind" AS ENUM ('CHURCH', 'INSTITUTION', 'INDIVIDUAL');

-- CreateEnum
CREATE TYPE "InstitutionKind" AS ENUM ('SEMINARY', 'DENOMINATION_BODY', 'MINISTRY', 'PUBLISHER', 'SCHOOL', 'OTHER');

-- CreateEnum
-- Library roles, not organisational ones. CONTRIBUTOR may upload and see its
-- own uploads' progress; READER may only retrieve.
CREATE TYPE "InstitutionMemberRole" AS ENUM ('ADMIN', 'CONTRIBUTOR', 'READER');

-- CreateEnum
CREATE TYPE "InstitutionMemberStatus" AS ENUM ('INVITED', 'ACTIVE', 'REMOVED');

-- CreateTable
CREATE TABLE "institutions" (
    "id" UUID NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "slug" VARCHAR(80) NOT NULL,
    "institutionKind" "InstitutionKind" NOT NULL DEFAULT 'OTHER',
    "contactEmail" VARCHAR(200),
    "country" VARCHAR(2),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "institutions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
-- Keys on userId, not subjectId, for the same reason church_memberships does:
-- a roster is a list of named people, and the clinical tables key on subjectId
-- with no foreign key back to User, so no join path runs from a membership to
-- a counseling record.
CREATE TABLE "institution_memberships" (
    "id" UUID NOT NULL,
    "institutionId" UUID NOT NULL,
    "userId" TEXT NOT NULL,
    "role" "InstitutionMemberRole" NOT NULL DEFAULT 'READER',
    "status" "InstitutionMemberStatus" NOT NULL DEFAULT 'INVITED',
    "invitedByUserId" TEXT,
    "invitedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acceptedAt" TIMESTAMPTZ(6),
    "inviteToken" VARCHAR(64),

    CONSTRAINT "institution_memberships_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "knowledge_owners" (
    "id" UUID NOT NULL,
    "kind" "KnowledgeOwnerKind" NOT NULL,
    "churchId" UUID,
    "institutionId" UUID,
    "userId" TEXT,
    "displayName" VARCHAR(200) NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "knowledge_owners_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "institutions_slug_key" ON "institutions"("slug");
CREATE UNIQUE INDEX "institution_memberships_inviteToken_key" ON "institution_memberships"("inviteToken");
CREATE UNIQUE INDEX "institution_memberships_institutionId_userId_key" ON "institution_memberships"("institutionId", "userId");
CREATE INDEX "institution_memberships_userId_status_idx" ON "institution_memberships"("userId", "status");
CREATE INDEX "institution_memberships_institutionId_status_idx" ON "institution_memberships"("institutionId", "status");

-- One owner per subject. Without these a church could acquire a second
-- library, and "the owner for this church" would stop being a single row.
CREATE UNIQUE INDEX "knowledge_owners_churchId_key" ON "knowledge_owners"("churchId");
CREATE UNIQUE INDEX "knowledge_owners_institutionId_key" ON "knowledge_owners"("institutionId");
CREATE UNIQUE INDEX "knowledge_owners_userId_key" ON "knowledge_owners"("userId");
CREATE INDEX "knowledge_owners_kind_isActive_idx" ON "knowledge_owners"("kind", "isActive");

-- AddForeignKey
ALTER TABLE "institution_memberships" ADD CONSTRAINT "institution_memberships_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "institution_memberships" ADD CONSTRAINT "institution_memberships_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "knowledge_owners" ADD CONSTRAINT "knowledge_owners_churchId_fkey" FOREIGN KEY ("churchId") REFERENCES "churches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "knowledge_owners" ADD CONSTRAINT "knowledge_owners_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "knowledge_owners" ADD CONSTRAINT "knowledge_owners_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Exactly one subject, and it must agree with kind.
--
-- Written here rather than in the write path because every retrieval filter in
-- this subsystem trusts this row. A row carrying both a churchId and a userId
-- would belong to two tenants at once, and the question the filter asks --
-- whose library is this -- would have two right answers.
--
-- Invisible to schema.prisma and to `prisma migrate diff`, so it will not be
-- regenerated if this file is ever rebuilt. It is named in the plan and in
-- src/lib/knowledge/owner.ts for that reason.
ALTER TABLE "knowledge_owners" ADD CONSTRAINT "knowledge_owners_one_subject" CHECK (
  ("kind" = 'CHURCH'      AND "churchId" IS NOT NULL AND "institutionId" IS NULL     AND "userId" IS NULL) OR
  ("kind" = 'INSTITUTION' AND "churchId" IS NULL     AND "institutionId" IS NOT NULL AND "userId" IS NULL) OR
  ("kind" = 'INDIVIDUAL'  AND "churchId" IS NULL     AND "institutionId" IS NULL     AND "userId" IS NOT NULL)
);

-- Backfill: every existing church keeps its library.
--
-- displayName is denormalised from the church so grounding can attribute a
-- passage without joining three tables per answer. It is a label, not the
-- authority on the church's name; a rename updates it through the write path.
INSERT INTO "knowledge_owners" ("id", "kind", "churchId", "displayName", "isActive", "createdAt", "updatedAt")
SELECT gen_random_uuid(), 'CHURCH', c."id", c."name", c."isActive", now(), now()
FROM "churches" c
ON CONFLICT ("churchId") DO NOTHING;

-- A church without an owner would silently lose its sermons the moment
-- retrieval moves to ownerId, and the loss would look like an empty library
-- rather than an error. Fail the migration instead.
DO $$
DECLARE missing BIGINT;
BEGIN
  SELECT count(*) INTO missing
  FROM "churches" c
  LEFT JOIN "knowledge_owners" o ON o."churchId" = c."id"
  WHERE o."id" IS NULL;

  IF missing > 0 THEN
    RAISE EXCEPTION 'knowledge_owners backfill incomplete: % church(es) have no owner', missing;
  END IF;
END $$;
