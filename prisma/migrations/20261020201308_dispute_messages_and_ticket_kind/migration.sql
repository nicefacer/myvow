-- The claim thread, and the ticket that can point at a claim (plan task B3).
--
-- The owner asked for four dispute surfaces: the claim, a ticket, chat and
-- email. Three of them already existed in some form -- the claim pipeline, the
-- Slice 6 support tickets with their staff queue, and the notification emitter
-- -- so the only new table here is the chat, and the only new columns are the
-- two that let an existing ticket say what it is about.
--
-- dispute_messages is encrypted, like the claim statements it sits beside: two
-- people arguing about counseling will describe the counseling.
-- support_messages is NOT encrypted, which is why the thread is not routed
-- through it.
--
-- SupportTicketKind defaults to GENERAL, so every ticket Slice 6 ever made
-- keeps its place in the queue unchanged and there is nothing to backfill.

-- CreateEnum
CREATE TYPE "DisputeMessageAuthor" AS ENUM ('BUYER', 'SELLER', 'ADMIN');

-- CreateEnum
CREATE TYPE "SupportTicketKind" AS ENUM ('GENERAL', 'DISPUTE', 'CONDUCT');

-- DropIndex

-- AlterTable
ALTER TABLE "support_tickets" ADD COLUMN     "disputeClaimId" UUID,
ADD COLUMN     "kind" "SupportTicketKind" NOT NULL DEFAULT 'GENERAL';

-- CreateTable
CREATE TABLE "dispute_messages" (
    "id" UUID NOT NULL,
    "claimId" UUID NOT NULL,
    "authorRole" "DisputeMessageAuthor" NOT NULL,
    "authorUserId" VARCHAR(64) NOT NULL,
    "encryptedBody" BYTEA NOT NULL,
    "keyVersion" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "dispute_messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "dispute_messages_claimId_createdAt_idx" ON "dispute_messages"("claimId", "createdAt");

-- CreateIndex
CREATE INDEX "support_tickets_kind_status_createdAt_idx" ON "support_tickets"("kind", "status", "createdAt");

-- CreateIndex
CREATE INDEX "support_tickets_disputeClaimId_idx" ON "support_tickets"("disputeClaimId");

-- AddForeignKey
ALTER TABLE "dispute_messages" ADD CONSTRAINT "dispute_messages_claimId_fkey" FOREIGN KEY ("claimId") REFERENCES "dispute_claims"("id") ON DELETE CASCADE ON UPDATE CASCADE;

