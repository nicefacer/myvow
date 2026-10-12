-- Slice 25b: notification severity (alerts) and a recency index for the bell.

-- AlterTable
ALTER TABLE "notifications" ADD COLUMN     "severity" TEXT NOT NULL DEFAULT 'INFO';

-- CreateIndex
CREATE INDEX "notifications_userId_createdAt_idx" ON "notifications"("userId", "createdAt");
