-- CreateEnum
CREATE TYPE "ShopFeeKind" AS ENUM ('PERCENT', 'FLAT');


-- AlterTable
ALTER TABLE "order_items" ADD COLUMN     "adminFeeCents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "refundedAt" TIMESTAMP(3),
ADD COLUMN     "refundedCents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "sellerUserId" TEXT,
ADD COLUMN     "shippingCents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "unitPriceCents" INTEGER;

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "actualProcessorFeeCents" INTEGER,
ADD COLUMN     "adminFeeCents" INTEGER,
ADD COLUMN     "paidAt" TIMESTAMP(3),
ADD COLUMN     "processingFeeCents" INTEGER,
ADD COLUMN     "productsCents" INTEGER,
ADD COLUMN     "shippingCents" INTEGER,
ADD COLUMN     "stripeCheckoutSessionId" VARCHAR(255),
ADD COLUMN     "taxCents" INTEGER,
ADD COLUMN     "totalCents" INTEGER;

-- AlterTable
ALTER TABLE "products" ADD COLUMN     "sellerUserId" TEXT,
ADD COLUMN     "shippingCents" INTEGER;

-- CreateTable
CREATE TABLE "shop_fee_settings" (
    "id" UUID NOT NULL,
    "kind" "ShopFeeKind" NOT NULL,
    "amount" INTEGER NOT NULL,
    "effectiveFrom" TIMESTAMPTZ(6) NOT NULL,
    "retiredAt" TIMESTAMPTZ(6),
    "changedByUserId" TEXT,
    "note" VARCHAR(300),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shop_fee_settings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "shop_fee_settings_retiredAt_effectiveFrom_idx" ON "shop_fee_settings"("retiredAt", "effectiveFrom");

-- CreateIndex
CREATE INDEX "order_items_sellerUserId_idx" ON "order_items"("sellerUserId");

-- CreateIndex
CREATE UNIQUE INDEX "orders_stripeCheckoutSessionId_key" ON "orders"("stripeCheckoutSessionId");

-- CreateIndex
CREATE INDEX "products_sellerUserId_status_idx" ON "products"("sellerUserId", "status");

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_sellerUserId_fkey" FOREIGN KEY ("sellerUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

