-- Per-viewer roadmap access. One row per person, revocable alone, so that
-- withdrawing one investor's access does not invalidate everyone else's.
CREATE TABLE "roadmap_access_grants" (
    "id" UUID NOT NULL,
    "label" VARCHAR(120) NOT NULL,
    "passwordHash" VARCHAR(72) NOT NULL,
    "issuedByUserId" VARCHAR(64) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(6),
    "revokedAt" TIMESTAMPTZ(6),
    "lastViewedAt" TIMESTAMPTZ(6),
    "viewCount" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "roadmap_access_grants_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "roadmap_access_grants_revokedAt_expiresAt_idx"
  ON "roadmap_access_grants"("revokedAt", "expiresAt");
