-- CreateEnum
CREATE TYPE "CoachProductOrderStatus" AS ENUM ('PENDING', 'PAID', 'DELIVERING', 'DELIVERED', 'ACCEPTED', 'REFUNDED', 'CANCELLED');


-- CreateTable
CREATE TABLE "coach_product_orders" (
    "id" UUID NOT NULL,
    "productId" TEXT NOT NULL,
    "packageId" TEXT NOT NULL,
    "buyerUserId" TEXT NOT NULL,
    "counselorId" UUID NOT NULL,
    "titleSnapshot" VARCHAR(200) NOT NULL,
    "packageSnapshot" JSONB NOT NULL,
    "grossCents" INTEGER NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "platformFeeBps" INTEGER NOT NULL,
    "platformTakeCents" INTEGER NOT NULL,
    "taxCents" INTEGER NOT NULL DEFAULT 0,
    "processorFeeCents" INTEGER,
    "coachPayoutCents" INTEGER,
    "status" "CoachProductOrderStatus" NOT NULL DEFAULT 'PENDING',
    "dueAt" TIMESTAMPTZ(6),
    "stripeCheckoutSessionId" VARCHAR(255),
    "stripePaymentIntentId" VARCHAR(255),
    "stripeTransferId" VARCHAR(255),
    "stripeRefundId" VARCHAR(255),
    "paidAt" TIMESTAMPTZ(6),
    "startedAt" TIMESTAMPTZ(6),
    "deliveredAt" TIMESTAMPTZ(6),
    "sentBackAt" TIMESTAMPTZ(6),
    "acceptedAt" TIMESTAMPTZ(6),
    "transferAfter" TIMESTAMPTZ(6),
    "transferredAt" TIMESTAMPTZ(6),
    "refundedAt" TIMESTAMPTZ(6),
    "lastTransferError" VARCHAR(300),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "coach_product_orders_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "coach_product_orders_stripeCheckoutSessionId_key" ON "coach_product_orders"("stripeCheckoutSessionId");

-- CreateIndex
CREATE UNIQUE INDEX "coach_product_orders_stripePaymentIntentId_key" ON "coach_product_orders"("stripePaymentIntentId");

-- CreateIndex
CREATE UNIQUE INDEX "coach_product_orders_stripeTransferId_key" ON "coach_product_orders"("stripeTransferId");

-- CreateIndex
CREATE UNIQUE INDEX "coach_product_orders_stripeRefundId_key" ON "coach_product_orders"("stripeRefundId");

-- CreateIndex
CREATE INDEX "coach_product_orders_counselorId_status_idx" ON "coach_product_orders"("counselorId", "status");

-- CreateIndex
CREATE INDEX "coach_product_orders_status_transferAfter_idx" ON "coach_product_orders"("status", "transferAfter");

-- CreateIndex
CREATE INDEX "coach_product_orders_buyerUserId_status_idx" ON "coach_product_orders"("buyerUserId", "status");

-- CreateIndex
CREATE INDEX "coach_product_orders_productId_idx" ON "coach_product_orders"("productId");

-- AddForeignKey
ALTER TABLE "coach_product_orders" ADD CONSTRAINT "coach_product_orders_productId_fkey" FOREIGN KEY ("productId") REFERENCES "coach_products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coach_product_orders" ADD CONSTRAINT "coach_product_orders_buyerUserId_fkey" FOREIGN KEY ("buyerUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coach_product_orders" ADD CONSTRAINT "coach_product_orders_counselorId_fkey" FOREIGN KEY ("counselorId") REFERENCES "counselors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

