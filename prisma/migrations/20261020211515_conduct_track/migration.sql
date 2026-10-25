-- The conduct track (plan task C2, amendment M3).
--
-- Two tables that MUST NEVER TOUCH THE MONEY. A report about how somebody
-- behaved cannot change a refund, a payout or who wins a dispute, and a
-- dispute cannot be decided on anything recorded here. The owner accepted the
-- reasoning: if conduct could void a refund, an accusation would become a
-- bargaining chip in every disagreement -- a seller losing a claim would have
-- reason to report the buyer, and a buyer who wanted free work would have
-- reason to provoke a reply they could report. That is the trick this system
-- exists to block, and linking the two tracks would have manufactured it.
--
-- A test asserts the separation at the import level: no module under
-- src/lib/money, src/lib/escrow or src/lib/disputes may import the moderation
-- library or name these models.
--
-- Three consequences, matching section 5a of the terms: a warning, a
-- restriction, removal. Never a fine, never a forfeiture. Every one of them
-- names the person who applied it, because taking somebody's account away
-- deserves the accountability a money decision gets.

-- CreateEnum
CREATE TYPE "ConductReportStatus" AS ENUM ('OPEN', 'ACTIONED', 'DISMISSED');

-- CreateEnum
CREATE TYPE "ConductActionKind" AS ENUM ('WARNING', 'RESTRICTION', 'REMOVAL');

-- DropIndex

-- CreateTable
CREATE TABLE "conduct_reports" (
    "id" UUID NOT NULL,
    "reporterUserId" VARCHAR(64) NOT NULL,
    "aboutUserId" VARCHAR(64) NOT NULL,
    "contextKind" VARCHAR(40),
    "contextId" VARCHAR(64),
    "encryptedDetail" BYTEA NOT NULL,
    "keyVersion" INTEGER NOT NULL DEFAULT 1,
    "status" "ConductReportStatus" NOT NULL DEFAULT 'OPEN',
    "reviewedByUserId" VARCHAR(64),
    "reviewedAt" TIMESTAMPTZ(6),
    "encryptedOutcome" BYTEA,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "conduct_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "conduct_actions" (
    "id" UUID NOT NULL,
    "userId" VARCHAR(64) NOT NULL,
    "kind" "ConductActionKind" NOT NULL,
    "reportId" UUID,
    "encryptedReason" BYTEA NOT NULL,
    "keyVersion" INTEGER NOT NULL DEFAULT 1,
    "appliedByUserId" VARCHAR(64) NOT NULL,
    "appliedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(6),
    "liftedByUserId" VARCHAR(64),
    "liftedAt" TIMESTAMPTZ(6),

    CONSTRAINT "conduct_actions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "conduct_reports_status_createdAt_idx" ON "conduct_reports"("status", "createdAt");

-- CreateIndex
CREATE INDEX "conduct_reports_aboutUserId_createdAt_idx" ON "conduct_reports"("aboutUserId", "createdAt");

-- CreateIndex
CREATE INDEX "conduct_reports_reporterUserId_createdAt_idx" ON "conduct_reports"("reporterUserId", "createdAt");

-- CreateIndex
CREATE INDEX "conduct_actions_userId_appliedAt_idx" ON "conduct_actions"("userId", "appliedAt");

-- CreateIndex
CREATE INDEX "conduct_actions_kind_appliedAt_idx" ON "conduct_actions"("kind", "appliedAt");

-- AddForeignKey
ALTER TABLE "conduct_actions" ADD CONSTRAINT "conduct_actions_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "conduct_reports"("id") ON DELETE SET NULL ON UPDATE CASCADE;

