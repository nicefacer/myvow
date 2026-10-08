-- AlterTable
ALTER TABLE "prayer_circle_sessions" ADD COLUMN     "egressId" TEXT,
ADD COLUMN     "recordRequested" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "recordedAt" TIMESTAMP(3),
ADD COLUMN     "recordingMediaId" TEXT;

