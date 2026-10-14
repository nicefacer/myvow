-- NOTE: the diff generator also emitted `DROP INDEX "sermon_chunks_embedding_idx"`
-- here. That is the pgvector index for sermon search; schema.prisma cannot
-- express it, so every diff wrongly proposes dropping it. Intentionally
-- removed -- see docs/superpowers memory prisma-migrate-workflow.md.

-- AlterTable
-- Table is new (added in 20260928230000_community_forum_v2) so any existing
-- rows keep a valid bannedById value; no backfill needed to relax NOT NULL.
ALTER TABLE "covenant_community_room_bans" ALTER COLUMN "bannedById" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "covenant_community_rooms_activeStatus_position_idx" ON "covenant_community_rooms"("activeStatus", "position");

-- AddForeignKey
ALTER TABLE "covenant_community_room_bans" ADD CONSTRAINT "covenant_community_room_bans_bannedById_fkey" FOREIGN KEY ("bannedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
