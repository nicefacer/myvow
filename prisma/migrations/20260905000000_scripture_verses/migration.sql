-- Adds the verified scripture corpus the citation guardrail checks against.
--
-- Authored with `migrate diff --from-migrations` rather than
-- --from-schema-datasource: the latter diffs against the LIVE database and
-- swept up unrelated drift (a gen_random_uuid() default on User.subjectId
-- that had been reintroduced out of band).
--
-- The generated diff also carried DROP INDEX "sermon_chunks_embedding_idx".
-- That is the pgvector index for sermon search, which cannot be expressed in
-- schema.prisma and so appears in every diff. It is removed here deliberately:
-- applying it would silently destroy sermon retrieval.

-- CreateTable
CREATE TABLE "scripture_verses" (
    "id" UUID NOT NULL,
    "translation" VARCHAR(16) NOT NULL,
    "book" VARCHAR(32) NOT NULL,
    "chapter" INTEGER NOT NULL,
    "verse" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "licenseNote" VARCHAR(255) NOT NULL,

    CONSTRAINT "scripture_verses_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "scripture_verses_translation_book_chapter_idx" ON "scripture_verses"("translation", "book", "chapter");

-- CreateIndex
CREATE UNIQUE INDEX "scripture_verses_translation_book_chapter_verse_key" ON "scripture_verses"("translation", "book", "chapter", "verse");

