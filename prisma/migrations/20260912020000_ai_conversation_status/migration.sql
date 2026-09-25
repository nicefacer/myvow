-- Panic suspends a conversation rather than deleting it: the user asked for a
-- way out of the screen, not a way to lose their history. The thread stays
-- intact and resumable behind a passkey tap.
CREATE TYPE "AiConversationStatus" AS ENUM ('ACTIVE', 'SUSPENDED_BY_USER');

ALTER TABLE "ai_conversations"
  ADD COLUMN "status" "AiConversationStatus" NOT NULL DEFAULT 'ACTIVE',
  ADD COLUMN "suspendedAt" TIMESTAMPTZ(6);
