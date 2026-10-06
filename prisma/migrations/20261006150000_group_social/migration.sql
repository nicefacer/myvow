-- AlterTable
ALTER TABLE "blog_posts" ADD COLUMN     "groupId" TEXT,
ADD COLUMN     "groupOnly" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "friend_posts" ADD COLUMN     "groupId" TEXT,
ADD COLUMN     "groupOnly" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "blog_posts_groupId_idx" ON "blog_posts"("groupId");

-- CreateIndex
CREATE INDEX "friend_posts_groupId_idx" ON "friend_posts"("groupId");

-- AddForeignKey
ALTER TABLE "blog_posts" ADD CONSTRAINT "blog_posts_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "groups"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "friend_posts" ADD CONSTRAINT "friend_posts_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "groups"("id") ON DELETE SET NULL ON UPDATE CASCADE;

