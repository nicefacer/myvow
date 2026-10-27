-- Escrow core: the marketplace can take money, hold it in Stripe's balance
-- while a service is delivered, and pay the counselor on release.
--
-- Keyed on subjectId rather than userId so a dump of the financial tables
-- carries no identity, and never touching the Wallet model, because a
-- counselor balance accruing there would make the platform a money
-- transmitter under state law.
-- CreateEnum
CREATE TYPE "EscrowStatus" AS ENUM ('PENDING_PAYMENT', 'HELD', 'DISPUTED', 'RELEASED', 'PARTIALLY_REFUNDED', 'REFUNDED', 'CHARGED_BACK');

-- CreateEnum
CREATE TYPE "EscrowActorClass" AS ENUM ('SYSTEM', 'CLIENT', 'COUNSELOR', 'ADMIN');

-- CreateEnum
CREATE TYPE "PaymentGateway" AS ENUM ('STRIPE_CONNECT', 'FLUTTERWAVE', 'PAYSTACK');

-- AlterTable
ALTER TABLE "counselors" ADD COLUMN     "payoutsEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "platformFeeBpsOverride" INTEGER,
ADD COLUMN     "stripeConnectAccountId" VARCHAR(100),
ADD COLUMN     "stripeOnboardedAt" TIMESTAMPTZ(6);

-- CreateTable
CREATE TABLE "platform_fee_settings" (
    "id" UUID NOT NULL,
    "feeBps" INTEGER NOT NULL,
    "effectiveFrom" TIMESTAMPTZ(6) NOT NULL,
    "retiredAt" TIMESTAMPTZ(6),
    "changedByUserId" TEXT,
    "note" VARCHAR(300),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_fee_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "service_scope_agreements" (
    "id" UUID NOT NULL,
    "serviceId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "includedDeliverables" TEXT NOT NULL,
    "exclusions" TEXT NOT NULL,
    "contentHash" VARCHAR(64) NOT NULL,
    "effectiveFrom" TIMESTAMPTZ(6) NOT NULL,
    "retiredAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "service_scope_agreements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "escrow_transactions" (
    "id" UUID NOT NULL,
    "subjectId" UUID NOT NULL,
    "counselorId" UUID NOT NULL,
    "counselingSessionId" UUID,
    "serviceId" TEXT,
    "scopeAgreementId" UUID,
    "scopeContentHash" VARCHAR(64),
    "sourceCurrency" VARCHAR(3) NOT NULL,
    "targetCurrency" VARCHAR(3) NOT NULL,
    "grossAmountSourceCents" INTEGER NOT NULL,
    "grossAmountTargetCents" INTEGER NOT NULL,
    "exchangeRateApplied" DECIMAL(18,8) NOT NULL DEFAULT 1,
    "discountCents" INTEGER NOT NULL DEFAULT 0,
    "platformFeeBps" INTEGER NOT NULL,
    "platformTakeCents" INTEGER NOT NULL,
    "counselorPayoutCents" INTEGER NOT NULL,
    "paymentGateway" "PaymentGateway" NOT NULL DEFAULT 'STRIPE_CONNECT',
    "gatewayPaymentRef" VARCHAR(100) NOT NULL,
    "gatewayTransferRef" VARCHAR(100),
    "gatewayRefundRef" VARCHAR(100),
    "status" "EscrowStatus" NOT NULL DEFAULT 'PENDING_PAYMENT',
    "counselorCompletedAt" TIMESTAMPTZ(6),
    "clientCompletedAt" TIMESTAMPTZ(6),
    "autoReleaseAt" TIMESTAMPTZ(6),
    "releasedAt" TIMESTAMPTZ(6),
    "refundedAt" TIMESTAMPTZ(6),
    "refundedCents" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "escrow_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "escrow_audit_trail" (
    "id" UUID NOT NULL,
    "escrowId" UUID NOT NULL,
    "previousStatus" "EscrowStatus",
    "newStatus" "EscrowStatus" NOT NULL,
    "triggeredByAction" VARCHAR(50) NOT NULL,
    "actorClass" "EscrowActorClass" NOT NULL,
    "recordedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "escrow_audit_trail_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "session_feedback" (
    "id" UUID NOT NULL,
    "escrowId" UUID NOT NULL,
    "providerTypeAtFeedback" "ProviderType" NOT NULL,
    "rating" INTEGER NOT NULL,
    "encryptedBody" BYTEA,
    "keyVersion" INTEGER NOT NULL DEFAULT 1,
    "isPublishable" BOOLEAN NOT NULL DEFAULT false,
    "publishedTestimonialId" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "session_feedback_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "platform_fee_settings_retiredAt_effectiveFrom_idx" ON "platform_fee_settings"("retiredAt", "effectiveFrom");

-- CreateIndex
CREATE INDEX "service_scope_agreements_serviceId_retiredAt_idx" ON "service_scope_agreements"("serviceId", "retiredAt");

-- CreateIndex
CREATE UNIQUE INDEX "service_scope_agreements_serviceId_version_key" ON "service_scope_agreements"("serviceId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "escrow_transactions_gatewayPaymentRef_key" ON "escrow_transactions"("gatewayPaymentRef");

-- CreateIndex
CREATE INDEX "escrow_transactions_subjectId_createdAt_idx" ON "escrow_transactions"("subjectId", "createdAt");

-- CreateIndex
CREATE INDEX "escrow_transactions_counselorId_status_idx" ON "escrow_transactions"("counselorId", "status");

-- CreateIndex
CREATE INDEX "escrow_transactions_status_autoReleaseAt_idx" ON "escrow_transactions"("status", "autoReleaseAt");

-- CreateIndex
CREATE INDEX "escrow_audit_trail_escrowId_recordedAt_idx" ON "escrow_audit_trail"("escrowId", "recordedAt");

-- CreateIndex
CREATE UNIQUE INDEX "session_feedback_escrowId_key" ON "session_feedback"("escrowId");

-- CreateIndex
CREATE UNIQUE INDEX "session_feedback_publishedTestimonialId_key" ON "session_feedback"("publishedTestimonialId");

-- CreateIndex
CREATE INDEX "session_feedback_providerTypeAtFeedback_createdAt_idx" ON "session_feedback"("providerTypeAtFeedback", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "counselors_stripeConnectAccountId_key" ON "counselors"("stripeConnectAccountId");

-- AddForeignKey
ALTER TABLE "service_scope_agreements" ADD CONSTRAINT "service_scope_agreements_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "coach_services"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "escrow_transactions" ADD CONSTRAINT "escrow_transactions_counselorId_fkey" FOREIGN KEY ("counselorId") REFERENCES "counselors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "escrow_transactions" ADD CONSTRAINT "escrow_transactions_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "coach_services"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "escrow_transactions" ADD CONSTRAINT "escrow_transactions_scopeAgreementId_fkey" FOREIGN KEY ("scopeAgreementId") REFERENCES "service_scope_agreements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "escrow_audit_trail" ADD CONSTRAINT "escrow_audit_trail_escrowId_fkey" FOREIGN KEY ("escrowId") REFERENCES "escrow_transactions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "session_feedback" ADD CONSTRAINT "session_feedback_escrowId_fkey" FOREIGN KEY ("escrowId") REFERENCES "escrow_transactions"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Append-only, the same guarantee engagement_consents has. A financial audit
-- trail that can be edited after the fact is not evidence of anything.
--
-- It inherited the gap in that guarantee too: FOR EACH ROW means no TRUNCATE
-- ever reached this guard, so the trail could be emptied in one statement
-- rather than edited. Refused since
-- 20261027214040_remaining_append_only_logs_refuse_truncate.
CREATE OR REPLACE FUNCTION reject_escrow_audit_mutation() RETURNS TRIGGER AS $fn$
BEGIN
  RAISE EXCEPTION 'escrow_audit_trail is append-only (attempted %)', TG_OP;
END;
$fn$ LANGUAGE plpgsql;

CREATE TRIGGER escrow_audit_trail_immutable
  BEFORE UPDATE OR DELETE ON escrow_audit_trail
  FOR EACH ROW EXECUTE FUNCTION reject_escrow_audit_mutation();

-- Seed the platform fee at 17%.
INSERT INTO platform_fee_settings (id, "feeBps", "effectiveFrom", note)
VALUES (gen_random_uuid(), 1700, now(), 'Initial platform rate');
