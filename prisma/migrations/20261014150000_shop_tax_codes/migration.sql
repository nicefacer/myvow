-- AlterTable
ALTER TABLE "order_items" ADD COLUMN     "taxCents" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "products" ADD COLUMN     "taxCode" VARCHAR(20);

