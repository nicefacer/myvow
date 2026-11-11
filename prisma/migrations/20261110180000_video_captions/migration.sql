-- Video captions (WCAG 1.2.2 Captions, Prerecorded).
--
-- Why this exists: videos uploaded to MyVow (course lessons, testimonies,
-- community posts, chat) had no way to carry captions. A caption track is
-- stored as its own media object (purpose 'video-captions', always WebVTT)
-- and linked from the VIDEO's row, so every surface that shows a video picks
-- up its captions without a column of its own. Deleting the caption object
-- clears the link; deleting the video leaves the caption to be removed by the
-- code that deletes the video (src/lib/storage/captions.ts).
--
-- media_objects already has RLS (owner-only) from
-- 20261104210000_postgres_rls_phase3_all_tables; a new nullable column needs
-- no policy change.

-- AlterTable
ALTER TABLE "media_objects" ADD COLUMN "captionsMediaId" UUID;

-- CreateIndex
CREATE INDEX "media_objects_captionsMediaId_idx" ON "media_objects"("captionsMediaId");

-- AddForeignKey
ALTER TABLE "media_objects" ADD CONSTRAINT "media_objects_captionsMediaId_fkey" FOREIGN KEY ("captionsMediaId") REFERENCES "media_objects"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Written by hand: a video cannot caption itself.
ALTER TABLE "media_objects" ADD CONSTRAINT "media_objects_captions_not_self_check"
  CHECK ("captionsMediaId" IS NULL OR "captionsMediaId" <> "id");
