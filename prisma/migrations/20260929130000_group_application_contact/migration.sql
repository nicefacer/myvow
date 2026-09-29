-- NOTE: the diff generator also emitted `DROP INDEX "sermon_chunks_embedding_idx"`
-- here. That is the pgvector index for sermon search; schema.prisma cannot
-- express it, so every diff wrongly proposes dropping it. Intentionally
-- removed -- see docs/superpowers memory prisma-migrate-workflow.md.

-- AlterTable
ALTER TABLE "group_applications" ADD COLUMN     "contactInfo" TEXT;
