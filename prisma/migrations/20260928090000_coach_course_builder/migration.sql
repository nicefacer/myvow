-- Slice 9: coach course builder (docs/superpowers/specs/2026-09-28-phase-2-roadmap.md).
--
-- Counsellor-authored marketplace courses with a Course -> Section -> Lesson ->
-- Activity structure, plus MediaObject, the index of files held in the
-- S3-compatible object store. Kept apart from the platform curriculum tables
-- (courses / course_modules), which are admin-seeded and certificate-bearing.
--
-- Written by hand in the shape `prisma migrate diff --from-migrations` emits
-- (the diff could not be run in the authoring environment), then applied to a
-- scratch database rebuilt from every earlier migration to confirm it runs.
-- The CHECK constraints at the end are raw SQL invisible to schema.prisma.

-- CreateEnum
CREATE TYPE "CoachCourseStatus" AS ENUM ('DRAFT', 'IN_REVIEW', 'CHANGES_REQUESTED', 'PUBLISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "CoachCourseVisibility" AS ENUM ('PRIVATE', 'UNLISTED', 'PUBLIC');

-- CreateEnum
CREATE TYPE "CoachLessonType" AS ENUM ('STANDARD', 'VIDEO', 'INTERACTIVE', 'ASSESSMENT');

-- CreateEnum
CREATE TYPE "CoachActivityType" AS ENUM ('LESSON', 'VIDEO', 'QUIZ', 'REFLECTION', 'WORKSHEET', 'JOURNAL', 'ASSIGNMENT', 'FLASHCARDS');

-- CreateEnum
CREATE TYPE "MediaObjectStatus" AS ENUM ('PENDING', 'READY', 'REJECTED');

-- CreateTable
CREATE TABLE "coach_courses" (
    "id" UUID NOT NULL,
    "ownerUserId" TEXT NOT NULL,
    "slug" VARCHAR(100) NOT NULL,
    "title" VARCHAR(150) NOT NULL,
    "subtitle" VARCHAR(200),
    "description" TEXT NOT NULL DEFAULT '',
    "category" VARCHAR(60),
    "audience" VARCHAR(60),
    "thumbnailMediaId" UUID,
    "learningOutcomes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "priceCents" INTEGER NOT NULL DEFAULT 0,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'USD',
    "status" "CoachCourseStatus" NOT NULL DEFAULT 'DRAFT',
    "visibility" "CoachCourseVisibility" NOT NULL DEFAULT 'PRIVATE',
    "version" INTEGER NOT NULL DEFAULT 1,
    "submittedAt" TIMESTAMPTZ(6),
    "publishedAt" TIMESTAMPTZ(6),
    "archivedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "coach_courses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coach_course_sections" (
    "id" UUID NOT NULL,
    "courseId" UUID NOT NULL,
    "title" VARCHAR(150) NOT NULL,
    "description" TEXT,
    "position" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "coach_course_sections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coach_course_lessons" (
    "id" UUID NOT NULL,
    "sectionId" UUID NOT NULL,
    "title" VARCHAR(150) NOT NULL,
    "summary" TEXT,
    "lessonType" "CoachLessonType" NOT NULL DEFAULT 'STANDARD',
    "estimatedMinutes" INTEGER NOT NULL DEFAULT 0,
    "position" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "coach_course_lessons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coach_course_activities" (
    "id" UUID NOT NULL,
    "lessonId" UUID NOT NULL,
    "type" "CoachActivityType" NOT NULL,
    "title" VARCHAR(150) NOT NULL,
    "position" INTEGER NOT NULL,
    "content" JSONB NOT NULL,
    "aiDraft" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "coach_course_activities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "media_objects" (
    "id" UUID NOT NULL,
    "ownerUserId" TEXT NOT NULL,
    "purpose" VARCHAR(40) NOT NULL,
    "scopeId" VARCHAR(64),
    "key" VARCHAR(300) NOT NULL,
    "contentType" VARCHAR(100) NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "originalName" VARCHAR(200) NOT NULL,
    "status" "MediaObjectStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "media_objects_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "coach_courses_slug_key" ON "coach_courses"("slug");

-- CreateIndex
CREATE INDEX "coach_courses_ownerUserId_status_idx" ON "coach_courses"("ownerUserId", "status");

-- CreateIndex
CREATE INDEX "coach_courses_status_visibility_publishedAt_idx" ON "coach_courses"("status", "visibility", "publishedAt");

-- CreateIndex
CREATE INDEX "coach_course_sections_courseId_position_idx" ON "coach_course_sections"("courseId", "position");

-- CreateIndex
CREATE INDEX "coach_course_lessons_sectionId_position_idx" ON "coach_course_lessons"("sectionId", "position");

-- CreateIndex
CREATE INDEX "coach_course_activities_lessonId_position_idx" ON "coach_course_activities"("lessonId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "media_objects_key_key" ON "media_objects"("key");

-- CreateIndex
CREATE INDEX "media_objects_ownerUserId_purpose_idx" ON "media_objects"("ownerUserId", "purpose");

-- CreateIndex
CREATE INDEX "media_objects_purpose_scopeId_idx" ON "media_objects"("purpose", "scopeId");

-- AddForeignKey
ALTER TABLE "coach_courses" ADD CONSTRAINT "coach_courses_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coach_course_sections" ADD CONSTRAINT "coach_course_sections_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "coach_courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coach_course_lessons" ADD CONSTRAINT "coach_course_lessons_sectionId_fkey" FOREIGN KEY ("sectionId") REFERENCES "coach_course_sections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coach_course_activities" ADD CONSTRAINT "coach_course_activities_lessonId_fkey" FOREIGN KEY ("lessonId") REFERENCES "coach_course_lessons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "media_objects" ADD CONSTRAINT "media_objects_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Guards the application also enforces, repeated here so a bug or a manual
-- write cannot store a negative price, a malformed currency, or a negative
-- position/duration/size.
ALTER TABLE "coach_courses" ADD CONSTRAINT "coach_courses_price_nonnegative" CHECK ("priceCents" >= 0);
ALTER TABLE "coach_courses" ADD CONSTRAINT "coach_courses_currency_iso" CHECK ("currency" ~ '^[A-Z]{3}$');
ALTER TABLE "coach_courses" ADD CONSTRAINT "coach_courses_version_positive" CHECK ("version" >= 1);
ALTER TABLE "coach_course_sections" ADD CONSTRAINT "coach_course_sections_position_nonnegative" CHECK ("position" >= 0);
ALTER TABLE "coach_course_lessons" ADD CONSTRAINT "coach_course_lessons_position_nonnegative" CHECK ("position" >= 0);
ALTER TABLE "coach_course_lessons" ADD CONSTRAINT "coach_course_lessons_minutes_nonnegative" CHECK ("estimatedMinutes" >= 0);
ALTER TABLE "coach_course_activities" ADD CONSTRAINT "coach_course_activities_position_nonnegative" CHECK ("position" >= 0);
ALTER TABLE "media_objects" ADD CONSTRAINT "media_objects_size_nonnegative" CHECK ("sizeBytes" >= 0);
