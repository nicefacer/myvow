-- CreateEnum
CREATE TYPE "PrayerSessionStatus" AS ENUM ('SCHEDULED', 'LIVE', 'ENDED');

-- CreateTable
CREATE TABLE "prayer_circle_sessions" (
    "id" TEXT NOT NULL,
    "circleId" TEXT NOT NULL,
    "scheduledAt" TIMESTAMP(3) NOT NULL,
    "status" "PrayerSessionStatus" NOT NULL DEFAULT 'SCHEDULED',
    "startedAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "prayer_circle_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "prayer_circle_sessions_circleId_scheduledAt_idx" ON "prayer_circle_sessions"("circleId", "scheduledAt");

-- AddForeignKey
ALTER TABLE "prayer_circle_sessions" ADD CONSTRAINT "prayer_circle_sessions_circleId_fkey" FOREIGN KEY ("circleId") REFERENCES "prayer_circles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

