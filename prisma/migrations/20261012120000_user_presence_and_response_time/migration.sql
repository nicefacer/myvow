-- AlterTable
ALTER TABLE "conversations" ADD COLUMN     "firstInboundAt" TIMESTAMP(3),
ADD COLUMN     "firstReplyAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "user_presence" (
    "userId" TEXT NOT NULL,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_presence_pkey" PRIMARY KEY ("userId")
);

-- CreateIndex
CREATE INDEX "user_presence_lastSeenAt_idx" ON "user_presence"("lastSeenAt");

-- AddForeignKey
ALTER TABLE "user_presence" ADD CONSTRAINT "user_presence_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

