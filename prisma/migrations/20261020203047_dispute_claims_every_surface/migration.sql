-- Disputes on every surface (plan task B4; decisions D10 and D11).
--
-- The claim pipeline was built for counseling and keyed to an escrow. The
-- owner's rule is that every surface gets one, so a claim now names its
-- purchase the way RefundRequest does, and escrowId stays only where the
-- relation earns its place -- counseling, whose state machine, audit trail and
-- freeze are all reached through it.
--
-- surfaceId is added NULLABLE, BACKFILLED from escrowId, and only then made
-- NOT NULL. Prisma's own diff proposed adding it NOT NULL with no default,
-- which would fail the moment there is one existing claim.
--
-- The three other surfaces each gain a disputedAt marker, because decision D5
-- requires the money to leave the payable balance the moment a dispute opens
-- and each surface releases money its own way: the product sweep neither
-- auto-accepts nor pays a disputed order, the course settlement skips a
-- disputed sale, and a disputed shop line is held against the seller's
-- withdrawable balance (the ledger is append-only, so a hold is a read-side
-- rule rather than an edit).

-- AlterTable
ALTER TABLE "coach_course_sales" ADD COLUMN     "disputedAt" TIMESTAMPTZ(6);

-- AlterTable
ALTER TABLE "coach_product_orders" ADD COLUMN     "disputedAt" TIMESTAMPTZ(6);

-- AlterTable
ALTER TABLE "order_items" ADD COLUMN     "disputedAt" TIMESTAMP(3);

-- AlterTable: the claim's own purchase, in three steps.
ALTER TABLE "dispute_claims" ADD COLUMN     "surface" "RefundSurface" NOT NULL DEFAULT 'ESCROW',
ADD COLUMN     "surfaceId" VARCHAR(64),
ALTER COLUMN "escrowId" DROP NOT NULL;

-- Every claim that exists today is a counseling claim, and its escrow is its
-- purchase. The default on `surface` already says ESCROW, so only the id is
-- copied across.
UPDATE "dispute_claims" SET "surfaceId" = "escrowId"::text WHERE "surfaceId" IS NULL;

ALTER TABLE "dispute_claims" ALTER COLUMN "surfaceId" SET NOT NULL;

-- One claim per purchase, ever: the rule escrowId's unique constraint carried
-- before this model covered four surfaces. A withdrawn claim cannot be
-- refiled, which stops a buyer freezing a seller's money again and again.
CREATE UNIQUE INDEX "dispute_claims_surface_surfaceId_key" ON "dispute_claims"("surface", "surfaceId");

-- Hand-written: a claim on counseling must carry its escrow, and a claim on
-- any other surface must not. Without this the two keys could disagree and the
-- freeze would be applied to the wrong row.
ALTER TABLE "dispute_claims"
  ADD CONSTRAINT "dispute_claims_escrow_only_for_counseling"
  CHECK (("surface" = 'ESCROW' AND "escrowId" IS NOT NULL AND "surfaceId" = "escrowId"::text)
      OR ("surface" <> 'ESCROW' AND "escrowId" IS NULL));
