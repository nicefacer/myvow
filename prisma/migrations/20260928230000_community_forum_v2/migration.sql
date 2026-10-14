-- CreateEnum
CREATE TYPE "CommunityMediaKind" AS ENUM ('IMAGE', 'VIDEO');

-- NOTE: the diff generator also emitted `DROP INDEX "sermon_chunks_embedding_idx"`
-- here. That is the pgvector index for sermon search; schema.prisma cannot
-- express it, so every diff wrongly proposes dropping it. Intentionally
-- removed -- see docs/superpowers memory prisma-migrate-workflow.md.

-- AlterTable
ALTER TABLE "covenant_community_comments" ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "editedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "covenant_community_posts" ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "editedAt" TIMESTAMP(3),
ADD COLUMN     "title" TEXT;

-- AlterTable
ALTER TABLE "covenant_community_rooms" ADD COLUMN     "iconKey" TEXT,
ADD COLUMN     "managerId" TEXT,
ADD COLUMN     "position" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "slug" TEXT,
ADD CONSTRAINT "covenant_community_rooms_position_check" CHECK ("position" >= 0);

-- Backfill: the v1 "Safe Rooms" table may already have rows in
-- staging/prod, so "slug" cannot be added as NOT NULL directly (Prisma's
-- @default(cuid()) in schema.prisma is a client-side default only, not a
-- Postgres default, so `migrate diff` cannot synthesize a backfill here).
-- Add nullable above, backfill below, then enforce NOT NULL, then index.
UPDATE "covenant_community_rooms" SET "slug" = gen_random_uuid()::text WHERE "slug" IS NULL;

-- AlterTable
ALTER TABLE "covenant_community_rooms" ALTER COLUMN "slug" SET NOT NULL;

-- CreateTable
CREATE TABLE "covenant_community_post_media" (
    "id" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "mediaId" UUID NOT NULL,
    "kind" "CommunityMediaKind" NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "covenant_community_post_media_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "covenant_community_post_media_position_check" CHECK ("position" >= 0)
);

-- CreateTable
CREATE TABLE "covenant_community_room_bans" (
    "id" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "bannedById" TEXT NOT NULL,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "covenant_community_room_bans_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "covenant_community_post_media_postId_idx" ON "covenant_community_post_media"("postId");

-- CreateIndex
CREATE UNIQUE INDEX "covenant_community_post_media_postId_position_key" ON "covenant_community_post_media"("postId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "covenant_community_room_bans_roomId_userId_key" ON "covenant_community_room_bans"("roomId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "covenant_community_rooms_slug_key" ON "covenant_community_rooms"("slug");

-- AddForeignKey
ALTER TABLE "covenant_community_rooms" ADD CONSTRAINT "covenant_community_rooms_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "covenant_community_post_media" ADD CONSTRAINT "covenant_community_post_media_postId_fkey" FOREIGN KEY ("postId") REFERENCES "covenant_community_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "covenant_community_room_bans" ADD CONSTRAINT "covenant_community_room_bans_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "covenant_community_rooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "covenant_community_room_bans" ADD CONSTRAINT "covenant_community_room_bans_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
