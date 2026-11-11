-- Between-sessions notes: the member releases a summary of their own
-- ChatRestore activity to the counselor they already hold an engagement with.
--
-- Why this table needs guards in SQL rather than only in TypeScript. It is the
-- one artefact that crosses the lane separation the rest of the schema is built
-- to maintain -- the solo-AI lane (ai_conversations) is deliberately not a
-- clinical record, and this carries a summary of it into the counseling lane.
-- A route that forgot to set releasedAt, or set status without it, would hand a
-- counselor a document the member never released, or leave one released with no
-- record of when. Neither is recoverable after the fact, so the coherence of
-- status against its timestamps is a CHECK, not a convention.
--
-- The read log is append-only for the same reason case_access_events is: a
-- member who releases clinical content about herself is entitled to know it was
-- read and by whom, and that entitlement is worth nothing if the row can be
-- amended by the people it holds accountable.

-- CreateEnum
CREATE TYPE "CounselorSessionNoteStatus" AS ENUM ('DRAFT', 'RELEASED', 'REVOKED');

-- CreateTable
CREATE TABLE "counselor_session_notes" (
    "id" UUID NOT NULL,
    "subjectId" UUID NOT NULL,
    "counselingSessionId" UUID NOT NULL,
    "periodStart" TIMESTAMPTZ(6) NOT NULL,
    "periodEnd" TIMESTAMPTZ(6) NOT NULL,
    "encryptedBody" BYTEA NOT NULL,
    "keyVersion" INTEGER NOT NULL DEFAULT 1,
    "riskLevel" VARCHAR(16) NOT NULL,
    "generatorVersion" VARCHAR(64) NOT NULL,
    "status" "CounselorSessionNoteStatus" NOT NULL DEFAULT 'DRAFT',
    "releasedAt" TIMESTAMPTZ(6),
    "revokedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "counselor_session_notes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "counselor_session_note_reads" (
    "id" UUID NOT NULL,
    "noteId" UUID NOT NULL,
    "counselorId" UUID NOT NULL,
    "readAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "counselor_session_note_reads_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "counselor_session_notes_counselingSessionId_status_idx" ON "counselor_session_notes"("counselingSessionId", "status");

-- CreateIndex
CREATE INDEX "counselor_session_notes_subjectId_createdAt_idx" ON "counselor_session_notes"("subjectId", "createdAt");

-- CreateIndex
CREATE INDEX "counselor_session_note_reads_noteId_readAt_idx" ON "counselor_session_note_reads"("noteId", "readAt");

-- CreateIndex
CREATE INDEX "counselor_session_note_reads_counselorId_readAt_idx" ON "counselor_session_note_reads"("counselorId", "readAt");

-- AddForeignKey
--
-- RESTRICT throughout, not CASCADE. A released note is clinical content the
-- member consented to share and the read log below is append-only, so a cascade
-- would either destroy that evidence or fail halfway through somebody else's
-- delete when it reached the immutable reads. Engagements are closed and aged
-- out by counseling_sessions.retentionExpiresAt, never deleted, so this blocks
-- nothing a normal operation does.
ALTER TABLE "counselor_session_notes" ADD CONSTRAINT "counselor_session_notes_counselingSessionId_fkey" FOREIGN KEY ("counselingSessionId") REFERENCES "counseling_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "counselor_session_note_reads" ADD CONSTRAINT "counselor_session_note_reads_noteId_fkey" FOREIGN KEY ("noteId") REFERENCES "counselor_session_notes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "counselor_session_note_reads" ADD CONSTRAINT "counselor_session_note_reads_counselorId_fkey" FOREIGN KEY ("counselorId") REFERENCES "counselors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Hand-written guards. Invisible to schema.prisma: migrate diff will not
-- regenerate these, so they must survive by hand in every future migration.
-- ---------------------------------------------------------------------------

-- A note describes a window, and a window that ends before it starts is a bug
-- in the caller that would otherwise be read as a clinical fact.
ALTER TABLE "counselor_session_notes"
  ADD CONSTRAINT "counselor_session_notes_period_ordered"
  CHECK ("periodEnd" >= "periodStart");

-- Status and its timestamps must agree, in every direction:
--   DRAFT    never released, never revoked -- the counselor has not seen it.
--   RELEASED released, not revoked.
--   REVOKED  released AND revoked: you cannot withdraw what was never shared,
--            and the release must remain on the record after the withdrawal.
ALTER TABLE "counselor_session_notes"
  ADD CONSTRAINT "counselor_session_notes_status_coherent"
  CHECK (
    ("status" = 'DRAFT'    AND "releasedAt" IS NULL     AND "revokedAt" IS NULL) OR
    ("status" = 'RELEASED' AND "releasedAt" IS NOT NULL AND "revokedAt" IS NULL) OR
    ("status" = 'REVOKED'  AND "releasedAt" IS NOT NULL AND "revokedAt" IS NOT NULL)
  );

-- A withdrawal cannot predate the release it withdraws.
ALTER TABLE "counselor_session_notes"
  ADD CONSTRAINT "counselor_session_notes_revoked_after_released"
  CHECK ("revokedAt" IS NULL OR "revokedAt" >= "releasedAt");

-- An empty body is not a note. The column is sealed ciphertext, so zero bytes
-- means the seal was skipped -- which would be a plaintext-shaped hole in the
-- one lane-crossing artefact on the platform.
ALTER TABLE "counselor_session_notes"
  ADD CONSTRAINT "counselor_session_notes_body_present"
  CHECK (octet_length("encryptedBody") > 0);

-- The read log is append-only, with no exception -- not even the revocation
-- that business_associate_agreements admits.
CREATE OR REPLACE FUNCTION reject_session_note_read_mutation() RETURNS TRIGGER AS $fn$
BEGIN
  RAISE EXCEPTION 'counselor_session_note_reads is append-only (attempted %)', TG_OP;
END;
$fn$ LANGUAGE plpgsql;

CREATE TRIGGER counselor_session_note_reads_immutable
  BEFORE UPDATE OR DELETE ON "counselor_session_note_reads"
  FOR EACH ROW EXECUTE FUNCTION reject_session_note_read_mutation();
