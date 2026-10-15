-- AlterTable
ALTER TABLE "coach_product_orders" ADD COLUMN     "quoteId" UUID;

-- AlterTable
ALTER TABLE "service_quotes" ADD COLUMN     "acceptedOrderId" UUID,
ADD COLUMN     "packageId" VARCHAR(40),
ADD COLUMN     "productId" VARCHAR(40);

-- CreateIndex
CREATE UNIQUE INDEX "coach_product_orders_quoteId_key" ON "coach_product_orders"("quoteId");

-- CreateIndex
CREATE UNIQUE INDEX "service_quotes_acceptedOrderId_key" ON "service_quotes"("acceptedOrderId");

