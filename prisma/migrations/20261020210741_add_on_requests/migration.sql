-- Add-ons (plan task C1; decision D12, amendment M8).
--
-- The preventive half of the refund design. A buyer who wants more than was
-- agreed, on work that has already started, asks for an ADD-ON; the seller
-- decides whether to do it free or name a price. Without somewhere to put that
-- request, scope growth arrives as a refund claim -- and the policy denies
-- that claim, because the work as agreed was delivered. This is what makes
-- the denial fair rather than a trap.
--
-- The money is not new, deliberately: a priced add-on is a ServiceQuote of the
-- new kind ADD_ON, which is the machinery that already turns a coach's bespoke
-- figure into a checkout, an escrow, a release and -- if it goes wrong -- a
-- claim. The only new table is the REQUEST, which is the half that did not
-- exist, because a quote has always started with the seller and an add-on
-- starts with the buyer.
--
-- The request text is encrypted: a buyer describing what more they want is
-- adding to a brief that on this platform can be counseling.

-- CreateEnum
CREATE TYPE "AddOnRequestStatus" AS ENUM ('ASKED', 'OFFERED_FREE', 'QUOTED', 'AGREED', 'DECLINED', 'WITHDRAWN');

-- AlterEnum
ALTER TYPE "QuoteKind" ADD VALUE 'ADD_ON';

-- DropIndex

-- AlterTable
ALTER TABLE "service_quotes" ADD COLUMN     "addOnRequestId" UUID;

-- CreateTable
CREATE TABLE "add_on_requests" (
    "id" UUID NOT NULL,
    "parentSurface" "RefundSurface" NOT NULL,
    "parentSurfaceId" VARCHAR(64) NOT NULL,
    "buyerUserId" VARCHAR(64) NOT NULL,
    "sellerUserId" VARCHAR(64) NOT NULL,
    "encryptedRequest" BYTEA NOT NULL,
    "encryptedReply" BYTEA,
    "keyVersion" INTEGER NOT NULL DEFAULT 1,
    "status" "AddOnRequestStatus" NOT NULL DEFAULT 'ASKED',
    "freeAgreed" BOOLEAN NOT NULL DEFAULT false,
    "askedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "answeredAt" TIMESTAMPTZ(6),
    "settledAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "add_on_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "add_on_requests_parentSurface_parentSurfaceId_idx" ON "add_on_requests"("parentSurface", "parentSurfaceId");

-- CreateIndex
CREATE INDEX "add_on_requests_sellerUserId_status_idx" ON "add_on_requests"("sellerUserId", "status");

-- CreateIndex
CREATE INDEX "add_on_requests_buyerUserId_status_idx" ON "add_on_requests"("buyerUserId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "service_quotes_addOnRequestId_key" ON "service_quotes"("addOnRequestId");

-- AddForeignKey
ALTER TABLE "service_quotes" ADD CONSTRAINT "service_quotes_addOnRequestId_fkey" FOREIGN KEY ("addOnRequestId") REFERENCES "add_on_requests"("id") ON DELETE SET NULL ON UPDATE CASCADE;

