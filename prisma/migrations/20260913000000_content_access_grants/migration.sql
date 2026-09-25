-- The grant table now gates the investor milestones page as well as the
-- roadmap, so its name is no longer accurate. Renamed rather than duplicated:
-- one viewer should carry one password, and revoking a relationship should
-- close every page it opened.
CREATE TYPE "AccessScope" AS ENUM ('ROADMAP', 'MILESTONES');

ALTER TABLE "roadmap_access_grants" RENAME TO "content_access_grants";
ALTER TABLE "content_access_grants" RENAME CONSTRAINT "roadmap_access_grants_pkey" TO "content_access_grants_pkey";
ALTER INDEX "roadmap_access_grants_revokedAt_expiresAt_idx" RENAME TO "content_access_grants_revokedAt_expiresAt_idx";

-- Existing grants were issued for the roadmap only, so they keep exactly the
-- access they were given. New rows must say what they open.
ALTER TABLE "content_access_grants"
  ADD COLUMN "scopes" "AccessScope"[] NOT NULL DEFAULT ARRAY['ROADMAP']::"AccessScope"[];
ALTER TABLE "content_access_grants" ALTER COLUMN "scopes" DROP DEFAULT;
