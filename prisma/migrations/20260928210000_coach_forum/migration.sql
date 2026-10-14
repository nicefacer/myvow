-- My Forum: coach-scoped community (CoachForum family).
-- One forum per coach profile with categories, explicit membership, posts,
-- comments, likes and reposts. The global CovenantCommunity is untouched.
-- See docs/superpowers/specs/2026-09-28-coach-my-forum-design.md.

-- CreateEnum
CREATE TYPE "CoachForumMemberStatus" AS ENUM ('ACTIVE', 'BANNED');

-- CreateTable
CREATE TABLE "coach_forums" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "guidelines" TEXT,
    "postApprovalRequired" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "coach_forums_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coach_forum_categories" (
    "id" TEXT NOT NULL,
    "forumId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "coach_forum_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coach_forum_members" (
    "id" TEXT NOT NULL,
    "forumId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" "CoachForumMemberStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "coach_forum_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coach_forum_posts" (
    "id" TEXT NOT NULL,
    "forumId" TEXT NOT NULL,
    "categoryId" TEXT,
    "authorUserId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "moderationStatus" TEXT NOT NULL DEFAULT 'APPROVED',
    "moderationFlag" TEXT,
    "likeCount" INTEGER NOT NULL DEFAULT 0,
    "repostCount" INTEGER NOT NULL DEFAULT 0,
    "commentCount" INTEGER NOT NULL DEFAULT 0,
    "engagementScore" INTEGER NOT NULL DEFAULT 0,
    "isPinned" BOOLEAN NOT NULL DEFAULT false,
    "repostOfId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "coach_forum_posts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coach_forum_comments" (
    "id" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "authorUserId" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "coach_forum_comments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coach_forum_post_likes" (
    "id" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "coach_forum_post_likes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "coach_forums_profileId_key" ON "coach_forums"("profileId");

-- CreateIndex
CREATE INDEX "coach_forum_categories_forumId_sortOrder_idx" ON "coach_forum_categories"("forumId", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "coach_forum_categories_forumId_slug_key" ON "coach_forum_categories"("forumId", "slug");

-- CreateIndex
CREATE INDEX "coach_forum_members_userId_idx" ON "coach_forum_members"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "coach_forum_members_forumId_userId_key" ON "coach_forum_members"("forumId", "userId");

-- CreateIndex
CREATE INDEX "coach_forum_posts_forumId_moderationStatus_createdAt_idx" ON "coach_forum_posts"("forumId", "moderationStatus", "createdAt");

-- CreateIndex
CREATE INDEX "coach_forum_posts_forumId_moderationStatus_engagementScore_idx" ON "coach_forum_posts"("forumId", "moderationStatus", "engagementScore");

-- CreateIndex
CREATE INDEX "coach_forum_comments_postId_createdAt_idx" ON "coach_forum_comments"("postId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "coach_forum_post_likes_postId_userId_key" ON "coach_forum_post_likes"("postId", "userId");

-- AddForeignKey
ALTER TABLE "coach_forums" ADD CONSTRAINT "coach_forums_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "coach_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coach_forum_categories" ADD CONSTRAINT "coach_forum_categories_forumId_fkey" FOREIGN KEY ("forumId") REFERENCES "coach_forums"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coach_forum_members" ADD CONSTRAINT "coach_forum_members_forumId_fkey" FOREIGN KEY ("forumId") REFERENCES "coach_forums"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coach_forum_members" ADD CONSTRAINT "coach_forum_members_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coach_forum_posts" ADD CONSTRAINT "coach_forum_posts_forumId_fkey" FOREIGN KEY ("forumId") REFERENCES "coach_forums"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coach_forum_posts" ADD CONSTRAINT "coach_forum_posts_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "coach_forum_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coach_forum_posts" ADD CONSTRAINT "coach_forum_posts_authorUserId_fkey" FOREIGN KEY ("authorUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coach_forum_posts" ADD CONSTRAINT "coach_forum_posts_repostOfId_fkey" FOREIGN KEY ("repostOfId") REFERENCES "coach_forum_posts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coach_forum_comments" ADD CONSTRAINT "coach_forum_comments_postId_fkey" FOREIGN KEY ("postId") REFERENCES "coach_forum_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coach_forum_comments" ADD CONSTRAINT "coach_forum_comments_authorUserId_fkey" FOREIGN KEY ("authorUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coach_forum_post_likes" ADD CONSTRAINT "coach_forum_post_likes_postId_fkey" FOREIGN KEY ("postId") REFERENCES "coach_forum_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coach_forum_post_likes" ADD CONSTRAINT "coach_forum_post_likes_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;