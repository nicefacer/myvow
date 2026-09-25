-- AlterTable
ALTER TABLE "human_reviews" ADD COLUMN "briefText" TEXT;
ALTER TABLE "human_reviews" ADD COLUMN "briefGeneratedAt" TIMESTAMPTZ(6);
ALTER TABLE "human_reviews" ADD COLUMN "briefModel" VARCHAR(64);
