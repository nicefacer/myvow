-- DropIndex
DROP INDEX "coach_product_orders_quoteId_key";

-- CreateIndex
CREATE INDEX "coach_product_orders_quoteId_idx" ON "coach_product_orders"("quoteId");

