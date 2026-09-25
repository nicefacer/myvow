-- Case handoff between counselors: a recorded PROPOSAL, not a silent access
-- transfer. counselorId is never moved here; access follows the consent flow.
-- Spurious pgvector DROP INDEX from migrate diff stripped.

-- CreateEnum
CREATE TYPE "CaseHandoffStatus" AS ENUM ('PROPOSED', 'ACCEPTED', 'DECLINED', 'CANCELLED');


-- CreateTable
CREATE TABLE "case_handoffs" (
    "id" UUID NOT NULL,
    "subjectId" UUID NOT NULL,
    "counselingSessionId" UUID NOT NULL,
    "fromCounselorId" UUID NOT NULL,
    "toCounselorId" UUID NOT NULL,
    "reason" VARCHAR(300) NOT NULL,
    "status" "CaseHandoffStatus" NOT NULL DEFAULT 'PROPOSED',
    "initiatedByUserId" TEXT,
    "respondedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "case_handoffs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "case_handoffs_toCounselorId_status_idx" ON "case_handoffs"("toCounselorId", "status");

-- CreateIndex
CREATE INDEX "case_handoffs_subjectId_createdAt_idx" ON "case_handoffs"("subjectId", "createdAt");

-- AddForeignKey
ALTER TABLE "case_handoffs" ADD CONSTRAINT "case_handoffs_counselingSessionId_fkey" FOREIGN KEY ("counselingSessionId") REFERENCES "counseling_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "case_handoffs" ADD CONSTRAINT "case_handoffs_fromCounselorId_fkey" FOREIGN KEY ("fromCounselorId") REFERENCES "counselors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "case_handoffs" ADD CONSTRAINT "case_handoffs_toCounselorId_fkey" FOREIGN KEY ("toCounselorId") REFERENCES "counselors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

