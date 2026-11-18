-- Knowledge Acquisition Network: a multi-tenant, contributed corpus.
--
-- Fifteen tables and sixteen enums behind one idea: material that the
-- fellowship gives to the fellowship, under a rights grant that says in
-- writing what may be done with it. The first tenant is the Churches of
-- Christ; nothing here is specific to it.
--
-- ============================================================================
-- What this is NOT
-- ============================================================================
-- It is not the sermon subsystem with a wider filter. sermons/sermon_chunks
-- hold ONE congregation's private preaching, which the upload attestation
-- promises is never shared with another church, never pooled and never trained
-- on. knowledge_resources hold material a contributor deliberately handed to a
-- denomination-wide corpus. The two must never be merged, and a sermon cannot
-- become a resource by an UPDATE: a resource with no live grant, no identified
-- author and no contributor is unusable by construction, and all three are
-- preconditions in the application.
--
-- ============================================================================
-- What the database enforces, rather than leaving to the application
-- ============================================================================
-- 1. ONE LIVE GRANT PER RESOURCE (partial unique index). Two live grants would
--    make "what may we do with this" depend on query order. Prisma has no
--    syntax for a partial index, so it lives here and is registered in
--    scripts/check-migration-drift.ts as expected-unexpressible.
--
-- 2. DENORMALISED TENANCY CANNOT DRIFT (trigger). resource_chunks,
--    resource_permission_grants and resource_attribution_events each carry a
--    copy of their resource's denominationId and contributorId, so that the
--    tenancy filter in retrieval never depends on a join being written
--    correctly at a call site -- the same reasoning as sermon_chunks.churchId.
--    A copy that can drift is worse than no copy, because the filter would
--    then be confidently wrong, so the trigger refuses any row whose copy
--    disagrees with its parent. A cross-tenant leak via this path is now a
--    constraint violation and not a code review.
--
-- 3. A GRANT THAT PERMITS NOTHING EVER IS REFUSED (CHECK). expiresAt before
--    embargoUntil is a grant that never opens, and storing one would be
--    recording a permission nobody has.
--
-- 4. CIPHERTEXT ALWAYS CARRIES ITS KEY VERSION (CHECK). encryptedBody without
--    keyVersion is unreadable after the next key rotation; the pair is what
--    makes it decryptable, so they are enforced to exist together.
--
-- 5. A WITHDRAWAL TIMESTAMP IMPLIES THE WITHDRAWN STATUS (CHECK). The
--    tombstone is the evidence that a withdrawal was honoured; a row with a
--    withdrawnAt and a READY status would be evidence of the opposite.
--
-- ============================================================================
-- Row-level security
-- ============================================================================
-- Every new table gets ENABLE + FORCE and no permissive policy, which denies
-- the restricted myvow_app role outright -- the fail-closed default that
-- 20261104210000_postgres_rls_phase3_all_tables set for every table without a
-- hand-written owner rule. No withRls() call site touches any of them. Each is
-- registered in RLS_ELEVATED_ONLY (src/lib/security/rls-coverage.ts), so
-- `npm run db:rls` accounts for it and a future table cannot ship without a
-- decision.
--
-- The ivfflat index on resource_chunks.embedding is also unexpressible in
-- schema.prisma (Prisma's @@index(type:) has no ivfflat), and is registered in
-- the drift check for the same reason as sermon_chunks_embedding_idx.

-- CreateEnum
CREATE TYPE "ContributorKind" AS ENUM ('CONGREGATION', 'UNIVERSITY', 'PUBLICATION', 'LECTURESHIP', 'LIBRARY', 'PREACHER', 'PERSONAL_ARCHIVE', 'PARACHURCH', 'OTHER');

-- CreateEnum
CREATE TYPE "ContributorStatus" AS ENUM ('PENDING', 'VERIFIED', 'SUSPENDED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "ContributorRole" AS ENUM ('OWNER', 'EDITOR', 'VIEWER');

-- CreateEnum
CREATE TYPE "ContributorMemberStatus" AS ENUM ('INVITED', 'ACTIVE', 'REMOVED');

-- CreateEnum
CREATE TYPE "AuthorRole" AS ENUM ('PREACHER', 'WRITER', 'TEACHER', 'EDITOR', 'TRANSLATOR', 'COMPILER', 'SPEAKER');

-- CreateEnum
CREATE TYPE "CategorySource" AS ENUM ('CONTRIBUTOR', 'STAFF', 'SYSTEM');

-- CreateEnum
CREATE TYPE "ResourceType" AS ENUM ('SERMON', 'SERMON_SERIES', 'LECTURE', 'CLASS_CURRICULUM', 'ARTICLE', 'PERIODICAL_ISSUE', 'BOOK_EXCERPT', 'COMMENTARY', 'BULLETIN', 'DEVOTIONAL', 'INTERVIEW', 'OTHER');

-- CreateEnum
CREATE TYPE "ResourceSourceType" AS ENUM ('AUDIO', 'TEXT', 'DOCUMENT');

-- CreateEnum
CREATE TYPE "ResourceStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'NEEDS_CHANGES', 'ACCEPTED', 'EXTRACTING', 'TRANSCRIBING', 'CHUNKING', 'EMBEDDING', 'READY', 'REJECTED', 'WITHDRAWN', 'FAILED');

-- CreateEnum
CREATE TYPE "LicenseKind" AS ENUM ('PUBLIC_DOMAIN', 'CC_BY', 'CC_BY_SA', 'CC_BY_NC', 'CC_BY_NC_SA', 'PERMISSION_GRANTED', 'CUSTOM');

-- CreateEnum
CREATE TYPE "RightsBasis" AS ENUM ('OWN_WORK', 'WORK_FOR_HIRE', 'WRITTEN_PERMISSION', 'ESTATE_PERMISSION', 'PUBLIC_DOMAIN', 'OPEN_LICENSE');

-- CreateEnum
CREATE TYPE "ResourceJobKind" AS ENUM ('EXTRACT', 'TRANSCRIBE', 'EMBED');

-- CreateEnum
CREATE TYPE "ResourceJobStatus" AS ENUM ('QUEUED', 'RUNNING', 'DONE', 'FAILED');

-- CreateEnum
CREATE TYPE "ProcessingActor" AS ENUM ('CONTRIBUTOR', 'STAFF', 'SYSTEM');

-- CreateEnum
CREATE TYPE "AttributionSurface" AS ENUM ('AI_ANSWER', 'SEARCH_RESULT', 'LIBRARY_PAGE', 'EXPORT');

-- CreateEnum
CREATE TYPE "ResourceRequestKind" AS ENUM ('CORRECTION', 'ATTRIBUTION_CHANGE', 'WITHDRAWAL');

-- CreateEnum
CREATE TYPE "ResourceRequestStatus" AS ENUM ('OPEN', 'ACKNOWLEDGED', 'RESOLVED', 'DECLINED');

-- CreateEnum
CREATE TYPE "ProspectStage" AS ENUM ('IDENTIFIED', 'CONTACTED', 'IN_CONVERSATION', 'INVITED', 'ONBOARDED', 'DECLINED', 'UNREACHABLE');

-- AlterTable
ALTER TABLE "churches" ADD COLUMN     "denominationId" UUID;

-- CreateTable
CREATE TABLE "denominations" (
    "id" UUID NOT NULL,
    "slug" VARCHAR(80) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "shortName" VARCHAR(80),
    "summary" VARCHAR(1000),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "acceptingContributions" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "denominations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "knowledge_contributors" (
    "id" UUID NOT NULL,
    "denominationId" UUID NOT NULL,
    "kind" "ContributorKind" NOT NULL,
    "displayName" VARCHAR(200) NOT NULL,
    "slug" VARCHAR(100) NOT NULL,
    "legalName" VARCHAR(200),
    "website" VARCHAR(300),
    "contactEmail" VARCHAR(254) NOT NULL,
    "city" VARCHAR(120),
    "region" VARCHAR(120),
    "country" VARCHAR(2),
    "churchId" UUID,
    "status" "ContributorStatus" NOT NULL DEFAULT 'PENDING',
    "verifiedAt" TIMESTAMPTZ(6),
    "verifiedByUserId" VARCHAR(64),
    "statusNote" VARCHAR(1000),
    "registeredByUserId" VARCHAR(64) NOT NULL,
    "defaultAttributionText" VARCHAR(300),
    "holdingsDescription" VARCHAR(2000),
    "privacyNoticeVersion" VARCHAR(80) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "knowledge_contributors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contributor_memberships" (
    "id" UUID NOT NULL,
    "contributorId" UUID NOT NULL,
    "userId" VARCHAR(64) NOT NULL,
    "role" "ContributorRole" NOT NULL DEFAULT 'EDITOR',
    "status" "ContributorMemberStatus" NOT NULL DEFAULT 'INVITED',
    "invitedByUserId" VARCHAR(64),
    "invitedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acceptedAt" TIMESTAMPTZ(6),
    "inviteToken" VARCHAR(64),

    CONSTRAINT "contributor_memberships_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "knowledge_authors" (
    "id" UUID NOT NULL,
    "denominationId" UUID NOT NULL,
    "displayName" VARCHAR(200) NOT NULL,
    "sortName" VARCHAR(200),
    "birthYear" INTEGER,
    "deathYear" INTEGER,
    "isDeceased" BOOLEAN NOT NULL DEFAULT false,
    "affiliation" VARCHAR(200),
    "notes" VARCHAR(2000),
    "enteredByContributorId" UUID,
    "mergedIntoAuthorId" UUID,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "knowledge_authors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "resource_authorships" (
    "id" UUID NOT NULL,
    "resourceId" UUID NOT NULL,
    "authorId" UUID NOT NULL,
    "role" "AuthorRole" NOT NULL DEFAULT 'PREACHER',
    "ordinal" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "resource_authorships_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "knowledge_categories" (
    "id" UUID NOT NULL,
    "denominationId" UUID NOT NULL,
    "slug" VARCHAR(100) NOT NULL,
    "label" VARCHAR(120) NOT NULL,
    "description" VARCHAR(500),
    "parentId" UUID,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "knowledge_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "resource_category_links" (
    "resourceId" UUID NOT NULL,
    "categoryId" UUID NOT NULL,
    "source" "CategorySource" NOT NULL DEFAULT 'CONTRIBUTOR',
    "assignedByUserId" VARCHAR(64),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "resource_category_links_pkey" PRIMARY KEY ("resourceId","categoryId")
);

-- CreateTable
CREATE TABLE "knowledge_resources" (
    "id" UUID NOT NULL,
    "denominationId" UUID NOT NULL,
    "contributorId" UUID NOT NULL,
    "title" VARCHAR(300) NOT NULL,
    "summary" VARCHAR(2000),
    "resourceType" "ResourceType" NOT NULL,
    "sourceType" "ResourceSourceType" NOT NULL,
    "language" VARCHAR(16) NOT NULL DEFAULT 'en',
    "storageKey" VARCHAR(600),
    "mimeType" VARCHAR(120),
    "byteSize" INTEGER,
    "issuedOn" DATE,
    "eventName" VARCHAR(200),
    "seriesTitle" VARCHAR(200),
    "citation" VARCHAR(300),
    "sourceUrl" VARCHAR(500),
    "status" "ResourceStatus" NOT NULL DEFAULT 'DRAFT',
    "encryptedBody" BYTEA,
    "keyVersion" INTEGER,
    "durationSeconds" INTEGER,
    "reviewedByUserId" VARCHAR(64),
    "reviewedAt" TIMESTAMPTZ(6),
    "reviewNote" VARCHAR(1000),
    "withdrawnAt" TIMESTAMPTZ(6),
    "withdrawnReason" VARCHAR(500),
    "withdrawnRequester" VARCHAR(200),
    "lastError" VARCHAR(1000),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "knowledge_resources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "resource_permission_grants" (
    "id" UUID NOT NULL,
    "resourceId" UUID NOT NULL,
    "contributorId" UUID NOT NULL,
    "denominationId" UUID NOT NULL,
    "licenseKind" "LicenseKind" NOT NULL,
    "rightsBasis" "RightsBasis" NOT NULL,
    "licenseNote" VARCHAR(1000),
    "allowIndexing" BOOLEAN NOT NULL DEFAULT false,
    "allowQuotation" BOOLEAN NOT NULL DEFAULT false,
    "allowFullTextDisplay" BOOLEAN NOT NULL DEFAULT false,
    "allowRedistribution" BOOLEAN NOT NULL DEFAULT false,
    "allowModelTraining" BOOLEAN NOT NULL DEFAULT false,
    "allowCommercialUse" BOOLEAN NOT NULL DEFAULT false,
    "allowDerivatives" BOOLEAN NOT NULL DEFAULT false,
    "attributionRequired" BOOLEAN NOT NULL DEFAULT true,
    "attributionText" VARCHAR(300) NOT NULL,
    "embargoUntil" TIMESTAMPTZ(6),
    "expiresAt" TIMESTAMPTZ(6),
    "grantedByUserId" VARCHAR(64) NOT NULL,
    "grantedByName" VARCHAR(200) NOT NULL,
    "grantedByTitle" VARCHAR(200),
    "termsText" TEXT NOT NULL,
    "termsHash" VARCHAR(64) NOT NULL,
    "termsVersion" INTEGER NOT NULL,
    "grantedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ipAddress" VARCHAR(45),
    "userAgent" VARCHAR(300),
    "supersededAt" TIMESTAMPTZ(6),
    "supersededByGrantId" UUID,

    CONSTRAINT "resource_permission_grants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "resource_chunks" (
    "id" UUID NOT NULL,
    "resourceId" UUID NOT NULL,
    "denominationId" UUID NOT NULL,
    "contributorId" UUID NOT NULL,
    "ordinal" INTEGER NOT NULL,
    "content" TEXT NOT NULL,
    "embedding" vector(384),
    "startsAtSeconds" INTEGER,
    "scriptureFindings" JSONB,
    "scriptureFindingCount" INTEGER NOT NULL DEFAULT 0,
    "scriptureCheckRevision" INTEGER,
    "scriptureCheckedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "resource_chunks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "resource_jobs" (
    "id" UUID NOT NULL,
    "resourceId" UUID NOT NULL,
    "kind" "ResourceJobKind" NOT NULL,
    "status" "ResourceJobStatus" NOT NULL DEFAULT 'QUEUED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" VARCHAR(1000),
    "runAfter" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "resource_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "resource_processing_events" (
    "id" UUID NOT NULL,
    "resourceId" UUID NOT NULL,
    "fromStatus" "ResourceStatus",
    "toStatus" "ResourceStatus" NOT NULL,
    "actor" "ProcessingActor" NOT NULL,
    "actorUserId" VARCHAR(64),
    "note" VARCHAR(1000),
    "at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "resource_processing_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "resource_attribution_events" (
    "id" UUID NOT NULL,
    "resourceId" UUID NOT NULL,
    "chunkId" UUID,
    "denominationId" UUID NOT NULL,
    "contributorId" UUID NOT NULL,
    "surface" "AttributionSurface" NOT NULL,
    "attributedAs" VARCHAR(300) NOT NULL,
    "occurredAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "resource_attribution_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "resource_requests" (
    "id" UUID NOT NULL,
    "resourceId" UUID NOT NULL,
    "contributorId" UUID NOT NULL,
    "kind" "ResourceRequestKind" NOT NULL,
    "status" "ResourceRequestStatus" NOT NULL DEFAULT 'OPEN',
    "body" VARCHAR(4000) NOT NULL,
    "requestedByUserId" VARCHAR(64) NOT NULL,
    "requestedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acknowledgedAt" TIMESTAMPTZ(6),
    "resolvedAt" TIMESTAMPTZ(6),
    "resolvedByUserId" VARCHAR(64),
    "resolution" VARCHAR(2000),

    CONSTRAINT "resource_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "acquisition_prospects" (
    "id" UUID NOT NULL,
    "denominationId" UUID NOT NULL,
    "kind" "ContributorKind" NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "website" VARCHAR(300),
    "region" VARCHAR(120),
    "contactName" VARCHAR(200),
    "contactEmail" VARCHAR(254),
    "contactRole" VARCHAR(120),
    "stage" "ProspectStage" NOT NULL DEFAULT 'IDENTIFIED',
    "notes" VARCHAR(4000),
    "ownerUserId" VARCHAR(64),
    "lastContactedAt" TIMESTAMPTZ(6),
    "inviteToken" VARCHAR(64),
    "invitedAt" TIMESTAMPTZ(6),
    "inviteExpiresAt" TIMESTAMPTZ(6),
    "contributorId" UUID,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "acquisition_prospects_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "denominations_slug_key" ON "denominations"("slug");

-- CreateIndex
CREATE INDEX "denominations_isActive_slug_idx" ON "denominations"("isActive", "slug");

-- CreateIndex
CREATE INDEX "knowledge_contributors_denominationId_status_idx" ON "knowledge_contributors"("denominationId", "status");

-- CreateIndex
CREATE INDEX "knowledge_contributors_contactEmail_idx" ON "knowledge_contributors"("contactEmail");

-- CreateIndex
CREATE UNIQUE INDEX "knowledge_contributors_denominationId_slug_key" ON "knowledge_contributors"("denominationId", "slug");

-- CreateIndex
CREATE UNIQUE INDEX "contributor_memberships_inviteToken_key" ON "contributor_memberships"("inviteToken");

-- CreateIndex
CREATE INDEX "contributor_memberships_contributorId_status_idx" ON "contributor_memberships"("contributorId", "status");

-- CreateIndex
CREATE INDEX "contributor_memberships_userId_status_idx" ON "contributor_memberships"("userId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "contributor_memberships_contributorId_userId_key" ON "contributor_memberships"("contributorId", "userId");

-- CreateIndex
CREATE INDEX "knowledge_authors_denominationId_sortName_idx" ON "knowledge_authors"("denominationId", "sortName");

-- CreateIndex
CREATE INDEX "knowledge_authors_denominationId_displayName_idx" ON "knowledge_authors"("denominationId", "displayName");

-- CreateIndex
CREATE INDEX "resource_authorships_authorId_idx" ON "resource_authorships"("authorId");

-- CreateIndex
CREATE UNIQUE INDEX "resource_authorships_resourceId_authorId_role_key" ON "resource_authorships"("resourceId", "authorId", "role");

-- CreateIndex
CREATE INDEX "knowledge_categories_denominationId_active_sortOrder_idx" ON "knowledge_categories"("denominationId", "active", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "knowledge_categories_denominationId_slug_key" ON "knowledge_categories"("denominationId", "slug");

-- CreateIndex
CREATE INDEX "resource_category_links_categoryId_idx" ON "resource_category_links"("categoryId");

-- CreateIndex
CREATE INDEX "knowledge_resources_denominationId_status_idx" ON "knowledge_resources"("denominationId", "status");

-- CreateIndex
CREATE INDEX "knowledge_resources_contributorId_status_idx" ON "knowledge_resources"("contributorId", "status");

-- CreateIndex
CREATE INDEX "knowledge_resources_denominationId_resourceType_idx" ON "knowledge_resources"("denominationId", "resourceType");

-- CreateIndex
CREATE INDEX "resource_permission_grants_resourceId_supersededAt_idx" ON "resource_permission_grants"("resourceId", "supersededAt");

-- CreateIndex
CREATE INDEX "resource_permission_grants_contributorId_idx" ON "resource_permission_grants"("contributorId");

-- CreateIndex
CREATE INDEX "resource_permission_grants_denominationId_allowModelTrainin_idx" ON "resource_permission_grants"("denominationId", "allowModelTraining");

-- CreateIndex
CREATE INDEX "resource_chunks_denominationId_idx" ON "resource_chunks"("denominationId");

-- CreateIndex
CREATE INDEX "resource_chunks_contributorId_idx" ON "resource_chunks"("contributorId");

-- CreateIndex
CREATE INDEX "resource_chunks_scriptureCheckRevision_idx" ON "resource_chunks"("scriptureCheckRevision");

-- CreateIndex
CREATE UNIQUE INDEX "resource_chunks_resourceId_ordinal_key" ON "resource_chunks"("resourceId", "ordinal");

-- CreateIndex
CREATE INDEX "resource_jobs_status_runAfter_idx" ON "resource_jobs"("status", "runAfter");

-- CreateIndex
CREATE INDEX "resource_jobs_resourceId_kind_idx" ON "resource_jobs"("resourceId", "kind");

-- CreateIndex
CREATE INDEX "resource_processing_events_resourceId_at_idx" ON "resource_processing_events"("resourceId", "at");

-- CreateIndex
CREATE INDEX "resource_attribution_events_resourceId_occurredAt_idx" ON "resource_attribution_events"("resourceId", "occurredAt");

-- CreateIndex
CREATE INDEX "resource_attribution_events_contributorId_occurredAt_idx" ON "resource_attribution_events"("contributorId", "occurredAt");

-- CreateIndex
CREATE INDEX "resource_requests_contributorId_status_idx" ON "resource_requests"("contributorId", "status");

-- CreateIndex
CREATE INDEX "resource_requests_status_requestedAt_idx" ON "resource_requests"("status", "requestedAt");

-- CreateIndex
CREATE INDEX "resource_requests_resourceId_idx" ON "resource_requests"("resourceId");

-- CreateIndex
CREATE UNIQUE INDEX "acquisition_prospects_inviteToken_key" ON "acquisition_prospects"("inviteToken");

-- CreateIndex
CREATE INDEX "acquisition_prospects_denominationId_stage_idx" ON "acquisition_prospects"("denominationId", "stage");

-- CreateIndex
CREATE INDEX "acquisition_prospects_denominationId_kind_idx" ON "acquisition_prospects"("denominationId", "kind");

-- AddForeignKey
ALTER TABLE "churches" ADD CONSTRAINT "churches_denominationId_fkey" FOREIGN KEY ("denominationId") REFERENCES "denominations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "knowledge_contributors" ADD CONSTRAINT "knowledge_contributors_denominationId_fkey" FOREIGN KEY ("denominationId") REFERENCES "denominations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "knowledge_contributors" ADD CONSTRAINT "knowledge_contributors_churchId_fkey" FOREIGN KEY ("churchId") REFERENCES "churches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contributor_memberships" ADD CONSTRAINT "contributor_memberships_contributorId_fkey" FOREIGN KEY ("contributorId") REFERENCES "knowledge_contributors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "knowledge_authors" ADD CONSTRAINT "knowledge_authors_denominationId_fkey" FOREIGN KEY ("denominationId") REFERENCES "denominations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "knowledge_authors" ADD CONSTRAINT "knowledge_authors_enteredByContributorId_fkey" FOREIGN KEY ("enteredByContributorId") REFERENCES "knowledge_contributors"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "knowledge_authors" ADD CONSTRAINT "knowledge_authors_mergedIntoAuthorId_fkey" FOREIGN KEY ("mergedIntoAuthorId") REFERENCES "knowledge_authors"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resource_authorships" ADD CONSTRAINT "resource_authorships_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "knowledge_resources"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resource_authorships" ADD CONSTRAINT "resource_authorships_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "knowledge_authors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "knowledge_categories" ADD CONSTRAINT "knowledge_categories_denominationId_fkey" FOREIGN KEY ("denominationId") REFERENCES "denominations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "knowledge_categories" ADD CONSTRAINT "knowledge_categories_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "knowledge_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resource_category_links" ADD CONSTRAINT "resource_category_links_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "knowledge_resources"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resource_category_links" ADD CONSTRAINT "resource_category_links_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "knowledge_categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "knowledge_resources" ADD CONSTRAINT "knowledge_resources_denominationId_fkey" FOREIGN KEY ("denominationId") REFERENCES "denominations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "knowledge_resources" ADD CONSTRAINT "knowledge_resources_contributorId_fkey" FOREIGN KEY ("contributorId") REFERENCES "knowledge_contributors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resource_permission_grants" ADD CONSTRAINT "resource_permission_grants_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "knowledge_resources"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resource_permission_grants" ADD CONSTRAINT "resource_permission_grants_contributorId_fkey" FOREIGN KEY ("contributorId") REFERENCES "knowledge_contributors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resource_chunks" ADD CONSTRAINT "resource_chunks_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "knowledge_resources"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resource_chunks" ADD CONSTRAINT "resource_chunks_contributorId_fkey" FOREIGN KEY ("contributorId") REFERENCES "knowledge_contributors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resource_jobs" ADD CONSTRAINT "resource_jobs_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "knowledge_resources"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resource_processing_events" ADD CONSTRAINT "resource_processing_events_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "knowledge_resources"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resource_attribution_events" ADD CONSTRAINT "resource_attribution_events_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "knowledge_resources"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resource_attribution_events" ADD CONSTRAINT "resource_attribution_events_contributorId_fkey" FOREIGN KEY ("contributorId") REFERENCES "knowledge_contributors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resource_requests" ADD CONSTRAINT "resource_requests_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "knowledge_resources"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resource_requests" ADD CONSTRAINT "resource_requests_contributorId_fkey" FOREIGN KEY ("contributorId") REFERENCES "knowledge_contributors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acquisition_prospects" ADD CONSTRAINT "acquisition_prospects_denominationId_fkey" FOREIGN KEY ("denominationId") REFERENCES "denominations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acquisition_prospects" ADD CONSTRAINT "acquisition_prospects_contributorId_fkey" FOREIGN KEY ("contributorId") REFERENCES "knowledge_contributors"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- ============================================================================
-- Vector index. ivfflat with cosine distance, matching sermon_chunks.
-- ============================================================================
-- lists = 100 is the same starting point the sermon index uses. It is a recall
-- / speed tradeoff tuned against corpus size; revisit it when a tenant's
-- corpus passes a few hundred thousand passages.
CREATE INDEX "resource_chunks_embedding_idx"
    ON "resource_chunks" USING ivfflat ("embedding" vector_cosine_ops)
    WITH (lists = 100);

-- ============================================================================
-- At most one LIVE permission grant per resource.
-- ============================================================================
-- A superseded grant keeps its row forever -- that is the point of an
-- append-only rights record -- so uniqueness has to be conditional on
-- supersededAt IS NULL. Without this, a second grant written before the first
-- was superseded (a double-submitted form, a retried request) would leave two
-- live answers to "may we index this", and which one applied would depend on
-- the order the query happened to return.
CREATE UNIQUE INDEX "resource_permission_grants_one_live"
    ON "resource_permission_grants" ("resourceId")
    WHERE "supersededAt" IS NULL;

-- ============================================================================
-- CHECK constraints
-- ============================================================================

-- Slugs are URL segments. A slug with a slash or an upper-case letter in it
-- resolves to a different path than the one stored, which is how a tenant ends
-- up unreachable by its own link.
ALTER TABLE "denominations"
    ADD CONSTRAINT "denominations_slug_shape"
    CHECK ("slug" ~ '^[a-z0-9][a-z0-9-]*$');

ALTER TABLE "knowledge_contributors"
    ADD CONSTRAINT "knowledge_contributors_slug_shape"
    CHECK ("slug" ~ '^[a-z0-9][a-z0-9-]*$');

ALTER TABLE "knowledge_categories"
    ADD CONSTRAINT "knowledge_categories_slug_shape"
    CHECK ("slug" ~ '^[a-z0-9][a-z0-9-]*$');

-- A category that is its own parent makes the taxonomy walk loop forever.
ALTER TABLE "knowledge_categories"
    ADD CONSTRAINT "knowledge_categories_no_self_parent"
    CHECK ("parentId" IS NULL OR "parentId" <> "id");

-- Same, for the author merge chain: a row merged into itself is both hidden
-- (because it is merged) and the target of its own redirect.
ALTER TABLE "knowledge_authors"
    ADD CONSTRAINT "knowledge_authors_no_self_merge"
    CHECK ("mergedIntoAuthorId" IS NULL OR "mergedIntoAuthorId" <> "id");

-- Dates that run backwards are a data-entry error, and an archive's whole
-- value is that its dates can be trusted.
ALTER TABLE "knowledge_authors"
    ADD CONSTRAINT "knowledge_authors_year_order"
    CHECK ("birthYear" IS NULL OR "deathYear" IS NULL OR "deathYear" >= "birthYear");

-- Ciphertext and its key version exist together or not at all. One without the
-- other is a row that cannot be decrypted after the next rotation.
ALTER TABLE "knowledge_resources"
    ADD CONSTRAINT "knowledge_resources_body_key_version"
    CHECK (("encryptedBody" IS NULL) = ("keyVersion" IS NULL));

-- The withdrawal tombstone is the evidence that a contributor's withdrawal was
-- honoured. A row carrying withdrawnAt in any other status is evidence of the
-- opposite, so it cannot be stored.
ALTER TABLE "knowledge_resources"
    ADD CONSTRAINT "knowledge_resources_withdrawn_status"
    CHECK ("withdrawnAt" IS NULL OR "status" = 'WITHDRAWN');

-- Language is matched case-sensitively in retrieval; storing "EN" and "en" as
-- two languages would silently halve a tenant's searchable corpus.
ALTER TABLE "knowledge_resources"
    ADD CONSTRAINT "knowledge_resources_language_lower"
    CHECK ("language" = lower("language") AND length("language") >= 2);

ALTER TABLE "knowledge_resources"
    ADD CONSTRAINT "knowledge_resources_byte_size_nonneg"
    CHECK ("byteSize" IS NULL OR "byteSize" >= 0);

-- A passage ordinal is a position, and retrieval orders by it.
ALTER TABLE "resource_chunks"
    ADD CONSTRAINT "resource_chunks_ordinal_nonneg"
    CHECK ("ordinal" >= 0);

-- You cannot quote a passage that was never indexed. Every other permission is
-- independent of indexing on purpose -- training runs over the stored text and
-- not the index, and redistribution is a copy rather than a retrieval -- so
-- this is the only implication the database asserts.
ALTER TABLE "resource_permission_grants"
    ADD CONSTRAINT "resource_permission_grants_quotation_needs_indexing"
    CHECK (NOT ("allowQuotation" AND NOT "allowIndexing"));

-- A required attribution with nothing to attribute is a credit line that
-- renders blank.
ALTER TABLE "resource_permission_grants"
    ADD CONSTRAINT "resource_permission_grants_attribution_present"
    CHECK (NOT "attributionRequired" OR length(btrim("attributionText")) > 0);

-- A grant whose expiry falls before its embargo lifts permits nothing, ever.
-- Storing one would record a permission that nobody actually has.
ALTER TABLE "resource_permission_grants"
    ADD CONSTRAINT "resource_permission_grants_window_order"
    CHECK ("expiresAt" IS NULL OR "embargoUntil" IS NULL OR "expiresAt" > "embargoUntil");

-- A successor grant implies the predecessor was superseded at a known moment.
-- (The reverse is allowed: a grant superseded by a withdrawal has no
-- successor.)
ALTER TABLE "resource_permission_grants"
    ADD CONSTRAINT "resource_permission_grants_superseded_pair"
    CHECK ("supersededByGrantId" IS NULL OR "supersededAt" IS NOT NULL);

-- A grant cannot supersede itself.
ALTER TABLE "resource_permission_grants"
    ADD CONSTRAINT "resource_permission_grants_no_self_supersede"
    CHECK ("supersededByGrantId" IS NULL OR "supersededByGrantId" <> "id");

-- An acceptance timestamp means the invitation was accepted, so the row cannot
-- still read INVITED.
ALTER TABLE "contributor_memberships"
    ADD CONSTRAINT "contributor_memberships_accepted_status"
    CHECK ("acceptedAt" IS NULL OR "status" <> 'INVITED');

-- A resolution timestamp belongs only to a request that reached an end state.
ALTER TABLE "resource_requests"
    ADD CONSTRAINT "resource_requests_resolved_status"
    CHECK ("resolvedAt" IS NULL OR "status" IN ('RESOLVED', 'DECLINED'));

-- A request with no words in it is a row nobody can act on.
ALTER TABLE "resource_requests"
    ADD CONSTRAINT "resource_requests_body_present"
    CHECK (length(btrim("body")) > 0);

-- An invitation token exists only alongside the moment it was sent, so an
-- expiry can always be judged.
ALTER TABLE "acquisition_prospects"
    ADD CONSTRAINT "acquisition_prospects_invite_pair"
    CHECK ("inviteToken" IS NULL OR "invitedAt" IS NOT NULL);

-- ============================================================================
-- The denormalised tenancy columns cannot drift from their parent
-- ============================================================================
-- Three tables carry a copy of their resource's denominationId and
-- contributorId so that retrieval filters on a column rather than on a join.
-- A copy that can drift is worse than no copy at all: the filter would be
-- confidently wrong, and one wrong row is a cross-tenant leak.
--
-- One function serves all three, because all three carry both columns under
-- the same names. plpgsql resolves NEW.<field> per trigger, so this is safe as
-- long as every table it is attached to has them -- which the ALTERs below
-- are the complete list of.
CREATE OR REPLACE FUNCTION knowledge_denorm_matches_resource()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    parent_denomination UUID;
    parent_contributor  UUID;
BEGIN
    SELECT "denominationId", "contributorId"
      INTO parent_denomination, parent_contributor
      FROM "knowledge_resources"
     WHERE "id" = NEW."resourceId";

    IF NOT FOUND THEN
        RAISE EXCEPTION
            'knowledge: % references resource % which does not exist',
            TG_TABLE_NAME, NEW."resourceId";
    END IF;

    IF NEW."denominationId" <> parent_denomination THEN
        RAISE EXCEPTION
            'knowledge: % denominationId % does not match resource % (%)',
            TG_TABLE_NAME, NEW."denominationId", NEW."resourceId", parent_denomination;
    END IF;

    IF NEW."contributorId" <> parent_contributor THEN
        RAISE EXCEPTION
            'knowledge: % contributorId % does not match resource % (%)',
            TG_TABLE_NAME, NEW."contributorId", NEW."resourceId", parent_contributor;
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER "resource_chunks_denorm_matches_resource"
    BEFORE INSERT OR UPDATE ON "resource_chunks"
    FOR EACH ROW EXECUTE FUNCTION knowledge_denorm_matches_resource();

CREATE TRIGGER "resource_permission_grants_denorm_matches_resource"
    BEFORE INSERT OR UPDATE ON "resource_permission_grants"
    FOR EACH ROW EXECUTE FUNCTION knowledge_denorm_matches_resource();

CREATE TRIGGER "resource_attribution_events_denorm_matches_resource"
    BEFORE INSERT OR UPDATE ON "resource_attribution_events"
    FOR EACH ROW EXECUTE FUNCTION knowledge_denorm_matches_resource();

-- ============================================================================
-- Row-level security: ENABLE + FORCE, no permissive policy
-- ============================================================================
-- Fail closed, exactly as phase 3 did for every table without a hand-written
-- owner rule. The elevated connection (DATABASE_URL, BYPASSRLS) is unaffected,
-- which is every route that reads these tables today. Point a withRls() path
-- at one of them and it returns nothing until a later migration gives it a
-- policy; that is the designed direction to fail in.
ALTER TABLE "denominations"               ENABLE ROW LEVEL SECURITY;
ALTER TABLE "denominations"               FORCE  ROW LEVEL SECURITY;
ALTER TABLE "knowledge_contributors"      ENABLE ROW LEVEL SECURITY;
ALTER TABLE "knowledge_contributors"      FORCE  ROW LEVEL SECURITY;
ALTER TABLE "contributor_memberships"     ENABLE ROW LEVEL SECURITY;
ALTER TABLE "contributor_memberships"     FORCE  ROW LEVEL SECURITY;
ALTER TABLE "knowledge_authors"           ENABLE ROW LEVEL SECURITY;
ALTER TABLE "knowledge_authors"           FORCE  ROW LEVEL SECURITY;
ALTER TABLE "resource_authorships"        ENABLE ROW LEVEL SECURITY;
ALTER TABLE "resource_authorships"        FORCE  ROW LEVEL SECURITY;
ALTER TABLE "knowledge_categories"        ENABLE ROW LEVEL SECURITY;
ALTER TABLE "knowledge_categories"        FORCE  ROW LEVEL SECURITY;
ALTER TABLE "resource_category_links"     ENABLE ROW LEVEL SECURITY;
ALTER TABLE "resource_category_links"     FORCE  ROW LEVEL SECURITY;
ALTER TABLE "knowledge_resources"         ENABLE ROW LEVEL SECURITY;
ALTER TABLE "knowledge_resources"         FORCE  ROW LEVEL SECURITY;
ALTER TABLE "resource_permission_grants"  ENABLE ROW LEVEL SECURITY;
ALTER TABLE "resource_permission_grants"  FORCE  ROW LEVEL SECURITY;
ALTER TABLE "resource_chunks"             ENABLE ROW LEVEL SECURITY;
ALTER TABLE "resource_chunks"             FORCE  ROW LEVEL SECURITY;
ALTER TABLE "resource_jobs"               ENABLE ROW LEVEL SECURITY;
ALTER TABLE "resource_jobs"               FORCE  ROW LEVEL SECURITY;
ALTER TABLE "resource_processing_events"  ENABLE ROW LEVEL SECURITY;
ALTER TABLE "resource_processing_events"  FORCE  ROW LEVEL SECURITY;
ALTER TABLE "resource_attribution_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "resource_attribution_events" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "resource_requests"           ENABLE ROW LEVEL SECURITY;
ALTER TABLE "resource_requests"           FORCE  ROW LEVEL SECURITY;
ALTER TABLE "acquisition_prospects"       ENABLE ROW LEVEL SECURITY;
ALTER TABLE "acquisition_prospects"       FORCE  ROW LEVEL SECURITY;
