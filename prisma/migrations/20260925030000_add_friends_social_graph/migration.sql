-- Slice 5 friends: affiliate attribution, pay-for-a-friend, and the friends
-- social graph (follow/feed/like/repost/tag). Friend chat and private
-- friend groups reuse the existing Conversation/Message and Group models
-- and need no schema change here.
-- Generated with `prisma migrate diff --from-migrations` per docs/schema-changes.md.
-- The `DROP INDEX "sermon_chunks_embedding_idx"` the diff always emits is
-- removed by hand: it is the pgvector ivfflat index, invisible to
-- schema.prisma, and leaving it in would drop a real index unrelated to this
-- change.

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "paidByUserId" TEXT;

-- CreateTable
CREATE TABLE "referral_attributions" (
    "id" TEXT NOT NULL,
    "referralLinkId" TEXT NOT NULL,
    "referrerUserId" TEXT NOT NULL,
    "referredUserId" TEXT NOT NULL,
    "rewardedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "referral_attributions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "follows" (
    "id" TEXT NOT NULL,
    "followerId" TEXT NOT NULL,
    "followingId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "follows_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "friend_posts" (
    "id" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "mediaUrl" TEXT,
    "mediaType" TEXT,
    "isAnonymous" BOOLEAN NOT NULL DEFAULT false,
    "moderationStatus" TEXT NOT NULL DEFAULT 'PENDING',
    "moderationFlag" TEXT,
    "likeCount" INTEGER NOT NULL DEFAULT 0,
    "repostCount" INTEGER NOT NULL DEFAULT 0,
    "engagementScore" INTEGER NOT NULL DEFAULT 0,
    "repostOfId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "friend_posts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "friend_post_likes" (
    "id" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "friend_post_likes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "friend_post_comments" (
    "id" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "friend_post_comments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "friend_post_tags" (
    "id" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "taggedUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "friend_post_tags_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "referral_attributions_referredUserId_key" ON "referral_attributions"("referredUserId");

-- CreateIndex
CREATE INDEX "referral_attributions_referrerUserId_idx" ON "referral_attributions"("referrerUserId");

-- CreateIndex
CREATE INDEX "follows_followingId_idx" ON "follows"("followingId");

-- CreateIndex
CREATE UNIQUE INDEX "follows_followerId_followingId_key" ON "follows"("followerId", "followingId");

-- CreateIndex
CREATE INDEX "friend_posts_authorId_moderationStatus_createdAt_idx" ON "friend_posts"("authorId", "moderationStatus", "createdAt");

-- CreateIndex
CREATE INDEX "friend_posts_moderationStatus_engagementScore_idx" ON "friend_posts"("moderationStatus", "engagementScore");

-- CreateIndex
CREATE UNIQUE INDEX "friend_post_likes_postId_userId_key" ON "friend_post_likes"("postId", "userId");

-- CreateIndex
CREATE INDEX "friend_post_comments_postId_createdAt_idx" ON "friend_post_comments"("postId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "friend_post_tags_postId_taggedUserId_key" ON "friend_post_tags"("postId", "taggedUserId");

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_paidByUserId_fkey" FOREIGN KEY ("paidByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "referral_attributions" ADD CONSTRAINT "referral_attributions_referralLinkId_fkey" FOREIGN KEY ("referralLinkId") REFERENCES "referral_links"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "referral_attributions" ADD CONSTRAINT "referral_attributions_referrerUserId_fkey" FOREIGN KEY ("referrerUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "referral_attributions" ADD CONSTRAINT "referral_attributions_referredUserId_fkey" FOREIGN KEY ("referredUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "follows" ADD CONSTRAINT "follows_followerId_fkey" FOREIGN KEY ("followerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "follows" ADD CONSTRAINT "follows_followingId_fkey" FOREIGN KEY ("followingId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "friend_posts" ADD CONSTRAINT "friend_posts_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "friend_posts" ADD CONSTRAINT "friend_posts_repostOfId_fkey" FOREIGN KEY ("repostOfId") REFERENCES "friend_posts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "friend_post_likes" ADD CONSTRAINT "friend_post_likes_postId_fkey" FOREIGN KEY ("postId") REFERENCES "friend_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "friend_post_likes" ADD CONSTRAINT "friend_post_likes_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "friend_post_comments" ADD CONSTRAINT "friend_post_comments_postId_fkey" FOREIGN KEY ("postId") REFERENCES "friend_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "friend_post_comments" ADD CONSTRAINT "friend_post_comments_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "friend_post_tags" ADD CONSTRAINT "friend_post_tags_postId_fkey" FOREIGN KEY ("postId") REFERENCES "friend_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "friend_post_tags" ADD CONSTRAINT "friend_post_tags_taggedUserId_fkey" FOREIGN KEY ("taggedUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

