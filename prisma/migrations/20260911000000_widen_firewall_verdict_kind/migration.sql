-- Widen firewall_events.verdictKind from 20 to 40 characters.
--
-- 'scripture_integrity' is 19, and recordFirewallEvent swallows write errors,
-- so the next slightly longer verdict name would have silently stopped
-- recording violations.
--
-- The generated diff also carried DROP INDEX "sermon_chunks_embedding_idx",
-- the pgvector index for sermon search. It is removed deliberately: it cannot
-- be expressed in schema.prisma, so it appears in every diff, and applying it
-- would destroy sermon retrieval.

-- AlterTable
ALTER TABLE "firewall_events" ALTER COLUMN "verdictKind" SET DATA TYPE VARCHAR(40);
