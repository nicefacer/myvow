-- AlterTable
ALTER TABLE "testimonial_live_sessions" ADD COLUMN     "egressId" TEXT,
ADD COLUMN     "recordRequested" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "recordingMediaId" TEXT;

