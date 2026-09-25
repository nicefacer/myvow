-- Slice 6 support & AI agents: staff can claim a ticket from the queue.
-- Generated with `prisma migrate diff --from-migrations` per docs/schema-changes.md.
-- The `DROP INDEX "sermon_chunks_embedding_idx"` the diff always emits is
-- removed by hand: it is the pgvector ivfflat index, invisible to
-- schema.prisma, and leaving it in would drop a real index unrelated to this
-- change.

-- AlterTable
ALTER TABLE "support_tickets" ADD COLUMN     "claimedByUserId" TEXT;

-- CreateIndex
CREATE INDEX "support_tickets_claimedByUserId_idx" ON "support_tickets"("claimedByUserId");

-- AddForeignKey
ALTER TABLE "support_tickets" ADD CONSTRAINT "support_tickets_claimedByUserId_fkey" FOREIGN KEY ("claimedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

