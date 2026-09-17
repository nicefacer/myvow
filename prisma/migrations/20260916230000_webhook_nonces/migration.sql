-- Nonces of signed webhook requests already accepted.
--
-- The Azure Functions sermon pipeline reports progress to
-- /api/webhooks/azure-functions/sermon-ingestion with an HMAC signature over a
-- timestamp, a nonce and the body. The signature and the time window stop a
-- forged or stale request; this table stops a captured one being replayed
-- inside the window. The unique index is what makes that hold when two copies
-- arrive at once. Rows are pruned once they are past the window.
--
-- The pgvector DROP INDEX that `migrate diff` emits was removed: Prisma cannot
-- see the index (it is raw SQL in the sermon migration), and it must stay.

-- CreateTable
CREATE TABLE "webhook_nonces" (
    "id" UUID NOT NULL,
    "source" VARCHAR(64) NOT NULL,
    "nonce" VARCHAR(128) NOT NULL,
    "receivedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "webhook_nonces_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "webhook_nonces_expiresAt_idx" ON "webhook_nonces"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "webhook_nonces_source_nonce_key" ON "webhook_nonces"("source", "nonce");
