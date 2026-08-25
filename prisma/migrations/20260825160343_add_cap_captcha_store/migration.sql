-- CreateTable
CREATE TABLE "cap_keys" (
    "key" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cap_keys_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "cap_keys_expiresAt_idx" ON "cap_keys"("expiresAt");

