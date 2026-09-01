-- Dispute resolution: AI triage, human finalisation.
--
-- Client statements, counselor replies, resolution notes and the AI brief are
-- all encrypted: a client explaining why counseling fell short will describe
-- the counseling, so these columns hold the same class of material as
-- counseling_messages.
--
-- dispute_triage records the model version and a hash of exactly what the
-- model was shown, and holds no refund figure -- a suggested number would
-- anchor reviewers hard enough that human finalisation becomes rubber-stamping.
-- CreateEnum
CREATE TYPE "DisputeClaimType" AS ENUM ('SCOPE_FAILURE', 'QUALITY_SHORTFALL', 'MISREPRESENTATION');

-- CreateEnum
CREATE TYPE "DisputeStatus" AS ENUM ('AWAITING_COUNSELOR', 'AWAITING_REVIEW', 'RESOLVED', 'WITHDRAWN');

-- CreateTable
CREATE TABLE "dispute_claims" (
    "id" UUID NOT NULL,
    "escrowId" UUID NOT NULL,
    "claimType" "DisputeClaimType" NOT NULL,
    "requestedRefundBps" INTEGER NOT NULL,
    "encryptedClientStatement" BYTEA NOT NULL,
    "encryptedCounselorReply" BYTEA,
    "counselorRepliedAt" TIMESTAMPTZ(6),
    "counselorReplyDueAt" TIMESTAMPTZ(6) NOT NULL,
    "keyVersion" INTEGER NOT NULL DEFAULT 1,
    "status" "DisputeStatus" NOT NULL DEFAULT 'AWAITING_COUNSELOR',
    "resolvedByUserId" TEXT,
    "resolutionRefundBps" INTEGER,
    "encryptedResolutionNote" BYTEA,
    "resolvedAt" TIMESTAMPTZ(6),
    "rematchOffered" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "dispute_claims_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dispute_triage" (
    "id" UUID NOT NULL,
    "claimId" UUID NOT NULL,
    "modelVersion" VARCHAR(60) NOT NULL,
    "inputHash" VARCHAR(64) NOT NULL,
    "encryptedBrief" BYTEA NOT NULL,
    "keyVersion" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "dispute_triage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_goodwill_payments" (
    "id" UUID NOT NULL,
    "counselorId" UUID NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "reason" VARCHAR(300) NOT NULL,
    "disputeClaimId" UUID,
    "approvedByUserId" TEXT NOT NULL,
    "approvedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "gatewayTransferRef" VARCHAR(100),

    CONSTRAINT "platform_goodwill_payments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "dispute_claims_escrowId_key" ON "dispute_claims"("escrowId");

-- CreateIndex
CREATE INDEX "dispute_claims_status_createdAt_idx" ON "dispute_claims"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "dispute_triage_claimId_key" ON "dispute_triage"("claimId");

-- CreateIndex
CREATE INDEX "platform_goodwill_payments_counselorId_approvedAt_idx" ON "platform_goodwill_payments"("counselorId", "approvedAt");

-- AddForeignKey
ALTER TABLE "dispute_claims" ADD CONSTRAINT "dispute_claims_escrowId_fkey" FOREIGN KEY ("escrowId") REFERENCES "escrow_transactions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dispute_triage" ADD CONSTRAINT "dispute_triage_claimId_fkey" FOREIGN KEY ("claimId") REFERENCES "dispute_claims"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_goodwill_payments" ADD CONSTRAINT "platform_goodwill_payments_counselorId_fkey" FOREIGN KEY ("counselorId") REFERENCES "counselors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

