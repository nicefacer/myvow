-- B2B church analytics: licence columns on churches, the church member
-- proxy table and the per-church daily metrics rollup.
--
-- The diff prisma generated for this migration also emitted
-- `DROP INDEX "sermon_chunks_embedding_idx";`. It was removed by hand: that is
-- a pgvector index, invisible to schema.prisma, so every diff proposes dropping
-- it. Leaving the line in would drop a real index on deploy.
--
-- It was not removed before this migration was first applied to the dev
-- database, so the index was dropped there and had to be recreated by hand
-- from 20260909000000_add_sermon_ingestion, and this file's checksum updated in
-- _prisma_migrations. Any other database that applied the unstripped version
-- needs the same repair; one that has not yet applied it needs nothing.
--
-- church_member_proxies as created here is corrected by
-- 20260916000000_pseudonymous_church_member_proxy (real user id -> subjectId,
-- one church per member -> one row per church and member).

-- AlterTable
ALTER TABLE "churches" ADD COLUMN     "maxMemberLicenses" INTEGER NOT NULL DEFAULT 50,
ADD COLUMN     "subscriptionTier" VARCHAR(30) NOT NULL DEFAULT 'Standard';

-- CreateTable
CREATE TABLE "church_member_proxies" (
    "proxyId" UUID NOT NULL,
    "churchId" UUID NOT NULL,
    "globalUserId" UUID NOT NULL,
    "joinedDate" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "church_member_proxies_pkey" PRIMARY KEY ("proxyId")
);

-- CreateTable
CREATE TABLE "church_dashboard_metrics" (
    "metricId" UUID NOT NULL,
    "churchId" UUID NOT NULL,
    "trackingDate" DATE NOT NULL,
    "activeUsersCount" INTEGER NOT NULL DEFAULT 0,
    "preMaritalSessionsCount" INTEGER NOT NULL DEFAULT 0,
    "marriageRestorationSessionsCount" INTEGER NOT NULL DEFAULT 0,
    "conflictResolutionSessionsCount" INTEGER NOT NULL DEFAULT 0,
    "escalationsToHumanCount" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "church_dashboard_metrics_pkey" PRIMARY KEY ("metricId")
);

-- CreateIndex
CREATE UNIQUE INDEX "church_member_proxies_globalUserId_key" ON "church_member_proxies"("globalUserId");

-- CreateIndex
CREATE INDEX "idx_metrics_church_date" ON "church_dashboard_metrics"("churchId", "trackingDate");

-- CreateIndex
CREATE UNIQUE INDEX "church_dashboard_metrics_churchId_trackingDate_key" ON "church_dashboard_metrics"("churchId", "trackingDate");

-- AddForeignKey
ALTER TABLE "church_member_proxies" ADD CONSTRAINT "church_member_proxies_churchId_fkey" FOREIGN KEY ("churchId") REFERENCES "churches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "church_dashboard_metrics" ADD CONSTRAINT "church_dashboard_metrics_churchId_fkey" FOREIGN KEY ("churchId") REFERENCES "churches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
