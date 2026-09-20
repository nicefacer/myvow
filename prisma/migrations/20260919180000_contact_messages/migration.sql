-- Messages from the public /contact form.
--
-- The form previously discarded what a visitor typed and rendered
-- "Message Sent!" regardless. This table is where a message goes now.
--
-- The DROP INDEX line that prisma migrate diff emits for
-- sermon_chunks_embedding_idx has been removed: that index is created by
-- raw SQL for pgvector, which the Prisma datamodel cannot represent, so
-- every diff proposes dropping it. Applying it deletes the index.


-- CreateTable
CREATE TABLE "contact_messages" (
    "id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "subject" VARCHAR(40) NOT NULL,
    "message" TEXT NOT NULL,
    "privacyNoticeVersion" VARCHAR(40) NOT NULL,
    "handledAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contact_messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "contact_messages_email_createdAt_idx" ON "contact_messages"("email", "createdAt");

-- CreateIndex
CREATE INDEX "contact_messages_handledAt_createdAt_idx" ON "contact_messages"("handledAt", "createdAt");

