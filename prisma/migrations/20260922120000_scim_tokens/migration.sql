-- Per-church SCIM bearer credentials for IdP provisioning (Entra ID, Okta).
-- Only the SHA-256 of a token is stored. The spurious pgvector DROP INDEX is
-- stripped.


-- CreateTable
CREATE TABLE "scim_tokens" (
    "id" UUID NOT NULL,
    "churchId" UUID NOT NULL,
    "tokenHash" VARCHAR(64) NOT NULL,
    "label" VARCHAR(100) NOT NULL,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMPTZ(6),
    "revokedAt" TIMESTAMPTZ(6),

    CONSTRAINT "scim_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "scim_tokens_tokenHash_key" ON "scim_tokens"("tokenHash");

-- CreateIndex
CREATE INDEX "scim_tokens_churchId_revokedAt_idx" ON "scim_tokens"("churchId", "revokedAt");

-- AddForeignKey
ALTER TABLE "scim_tokens" ADD CONSTRAINT "scim_tokens_churchId_fkey" FOREIGN KEY ("churchId") REFERENCES "churches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

