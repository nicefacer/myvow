-- Slice 3 ChatRestore rolling-window volume: one row per counted chat turn.
-- Generated with `prisma migrate diff --from-migrations` per docs/schema-changes.md.
-- The `DROP INDEX "sermon_chunks_embedding_idx"` the diff always emits is
-- removed by hand: it is the pgvector ivfflat index, invisible to
-- schema.prisma, and leaving it in would drop a real index unrelated to this
-- change.

-- CreateTable
CREATE TABLE "chat_usage_events" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "chat_usage_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "chat_usage_events_userId_createdAt_idx" ON "chat_usage_events"("userId", "createdAt");

-- AddForeignKey
ALTER TABLE "chat_usage_events" ADD CONSTRAINT "chat_usage_events_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

