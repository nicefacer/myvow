-- CreateEnum
CREATE TYPE "QuoteKind" AS ENUM ('CUSTOM_SESSION', 'BUNDLE', 'PRODUCT_LINK');

-- AlterEnum
ALTER TYPE "MessageKind" ADD VALUE 'OFFER';

-- AlterEnum
ALTER TYPE "QuoteStatus" ADD VALUE 'DECLINED';


-- AlterTable
ALTER TABLE "messages" ADD COLUMN     "offerId" UUID;

-- AlterTable
ALTER TABLE "service_quotes" ADD COLUMN     "conversationId" TEXT,
ADD COLUMN     "deliveryDays" INTEGER,
ADD COLUMN     "durationLabel" VARCHAR(60),
ADD COLUMN     "kind" "QuoteKind" NOT NULL DEFAULT 'CUSTOM_SESSION',
ADD COLUMN     "moderationFlag" TEXT;

-- CreateIndex
CREATE INDEX "service_quotes_conversationId_idx" ON "service_quotes"("conversationId");

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_offerId_fkey" FOREIGN KEY ("offerId") REFERENCES "service_quotes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_quotes" ADD CONSTRAINT "service_quotes_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "conversations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

