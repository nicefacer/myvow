-- Analytics run log.
--
-- Records who ran which named query and how much of the result was withheld
-- for being below the cohort floor. A de-identified aggregate is not a
-- disclosure, so this is not an accounting-of-disclosures record -- it is the
-- evidence that the boundary held, which is what an auditor asks for first.
--
-- NOTE: `prisma migrate diff` also proposed dropping sermon_chunks_embedding_idx
-- here. That drop was removed deliberately. The ivfflat index cannot be
-- expressed in schema.prisma, so the diff proposes removing it on every run;
-- db:check carries a matching allowlist entry.

-- CreateTable
CREATE TABLE "analytics_runs" (
    "id" UUID NOT NULL,
    "ranByUserId" VARCHAR(64) NOT NULL,
    "queryName" VARCHAR(80) NOT NULL,
    "bucketCount" INTEGER NOT NULL,
    "suppressedCount" INTEGER NOT NULL,
    "ranAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "analytics_runs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "analytics_runs_ranByUserId_ranAt_idx" ON "analytics_runs"("ranByUserId", "ranAt");

