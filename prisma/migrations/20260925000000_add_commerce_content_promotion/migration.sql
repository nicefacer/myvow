-- Slice 2 commerce-content: BlogPost audience split, user-submitted events,
-- and the promote-to-directory spine (PromotionRequest + ProgramListing).
-- Generated with `prisma migrate diff --from-migrations` per docs/schema-changes.md.
-- The `DROP INDEX "sermon_chunks_embedding_idx"` the diff always emits is
-- removed by hand: it is the pgvector ivfflat index, invisible to
-- schema.prisma, and leaving it in would drop a real index unrelated to this
-- change.

-- CreateEnum
CREATE TYPE "PostAudience" AS ENUM ('COMMUNITY', 'PUBLIC');

-- CreateEnum
CREATE TYPE "PromotionEntityType" AS ENUM ('EVENT', 'PROGRAM', 'PRODUCT', 'BLOG_POST');

-- CreateEnum
CREATE TYPE "PromotionStatus" AS ENUM ('PENDING', 'APPROVED', 'CHANGES_REQUESTED', 'REJECTED', 'PAID', 'LIVE');

-- CreateEnum
CREATE TYPE "ProgramListingStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'PUBLISHED', 'REJECTED', 'ARCHIVED');

-- AlterTable
ALTER TABLE "blog_posts" ADD COLUMN     "audience" "PostAudience" NOT NULL DEFAULT 'PUBLIC';

-- AlterTable
ALTER TABLE "events" ADD COLUMN     "submittedByUserId" TEXT;

-- CreateTable
CREATE TABLE "promotion_requests" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "entityType" "PromotionEntityType" NOT NULL,
    "entityId" TEXT NOT NULL,
    "details" JSONB NOT NULL,
    "status" "PromotionStatus" NOT NULL DEFAULT 'PENDING',
    "moderationFlag" TEXT,
    "adminNote" TEXT,
    "feeTier" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "promotion_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "program_listings" (
    "id" TEXT NOT NULL,
    "submittedByUserId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "category" TEXT,
    "contactInfo" TEXT,
    "website" TEXT,
    "status" "ProgramListingStatus" NOT NULL DEFAULT 'DRAFT',
    "boostedUntil" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "program_listings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "promotion_requests_status_createdAt_idx" ON "promotion_requests"("status", "createdAt");

-- CreateIndex
CREATE INDEX "promotion_requests_userId_createdAt_idx" ON "promotion_requests"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "promotion_requests_entityType_entityId_idx" ON "promotion_requests"("entityType", "entityId");

-- CreateIndex
CREATE UNIQUE INDEX "program_listings_slug_key" ON "program_listings"("slug");

-- CreateIndex
CREATE INDEX "program_listings_status_createdAt_idx" ON "program_listings"("status", "createdAt");

-- AddForeignKey
ALTER TABLE "events" ADD CONSTRAINT "events_submittedByUserId_fkey" FOREIGN KEY ("submittedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promotion_requests" ADD CONSTRAINT "promotion_requests_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "program_listings" ADD CONSTRAINT "program_listings_submittedByUserId_fkey" FOREIGN KEY ("submittedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

