-- CreateEnum
CREATE TYPE "CoachStorefrontSectionKind" AS ENUM ('BANNER', 'IDENTITY', 'ABOUT', 'SERVICES', 'SESSIONS', 'COURSES', 'CREDENTIALS', 'TESTIMONIALS', 'FAQ', 'CONTACT_CTA');

-- CreateEnum
CREATE TYPE "CoachStorefrontTheme" AS ENUM ('PLUM', 'LEAF', 'ROSE', 'SLATE');

-- AlterTable
ALTER TABLE "coach_profiles" ADD COLUMN     "theme" "CoachStorefrontTheme" NOT NULL DEFAULT 'PLUM';

-- CreateTable
CREATE TABLE "coach_storefront_sections" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "kind" "CoachStorefrontSectionKind" NOT NULL,
    "isVisible" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "settings" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "coach_storefront_sections_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "coach_storefront_sections_profileId_sortOrder_idx" ON "coach_storefront_sections"("profileId", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "coach_storefront_sections_profileId_kind_key" ON "coach_storefront_sections"("profileId", "kind");

-- AddForeignKey
ALTER TABLE "coach_storefront_sections" ADD CONSTRAINT "coach_storefront_sections_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "coach_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

