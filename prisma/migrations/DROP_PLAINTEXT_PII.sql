-- ===========================================================================
-- STEP 3 OF THE PHI CUTOVER — NOT YET SAFE TO RUN. NOT A PRISMA MIGRATION.
--
-- This file is deliberately parked outside a timestamped migration directory
-- so `prisma migrate deploy` will not pick it up. Running it today breaks the
-- application.
--
-- Why it is not runnable yet
-- -------------------------
-- 68 source files still read User.firstName / lastName / phone / address
-- directly, and NextAuth authenticates by looking up User.email. Dropping
-- these columns before those readers move to src/lib/identity.ts takes down
-- login along with most of the app. That is what makes the dual-read window a
-- window rather than a single deployment: the backfill and the drop cannot be
-- the same change.
--
-- Preconditions — every one of these must hold
-- --------------------------------------------
--   1. npm run phi:backfill  reports "remaining unsealed: 0"
--   2. npm run ai:encrypt    reports "pending: 0, rows still holding plaintext: 0"
--   3. No source file outside src/lib/identity.ts selects firstName, lastName,
--      phone or address from User:
--        grep -rn "firstName\|lastName" src/ --include=*.ts --include=*.tsx
--   4. Authentication resolves users via findUserIdByEmail(), not
--      prisma.user.findUnique({ where: { email } }). NextAuth's Prisma adapter
--      needs User.email, so either keep that one column or move the adapter
--      onto the blind index first — decide this explicitly before proceeding.
--   5. A restorable backup exists. This is irreversible: the plaintext is the
--      only copy of anything the encryption key cannot open.
--   6. ENCRYPTION_KEY and BLIND_INDEX_KEY are backed up in the secret manager.
--      After this runs, losing them means losing every identity permanently.
--
-- Then copy this into prisma/migrations/<timestamp>_drop_plaintext_pii/ and
-- run prisma migrate deploy, having first removed the matching fields from
-- schema.prisma.
-- ===========================================================================

BEGIN;

-- Refuse to run if anything is still unsealed. Cheaper than restoring a backup.
DO $$
DECLARE
  unsealed INT;
  plaintext_msgs INT;
BEGIN
  SELECT count(*) INTO unsealed
  FROM "User" u LEFT JOIN "users_phi" p ON p."userId" = u."id"
  WHERE p."id" IS NULL;
  IF unsealed > 0 THEN
    RAISE EXCEPTION '% account(s) have no users_phi row; run npm run phi:backfill first', unsealed;
  END IF;

  SELECT count(*) INTO plaintext_msgs
  FROM "ai_chat_messages" WHERE "encryptedContent" IS NULL;
  IF plaintext_msgs > 0 THEN
    RAISE EXCEPTION '% assistant message(s) unencrypted; run npm run ai:encrypt first', plaintext_msgs;
  END IF;
END $$;

-- Assistant messages: ciphertext becomes the only copy.
ALTER TABLE "ai_chat_messages" DROP CONSTRAINT "ai_chat_messages_content_present_check";
ALTER TABLE "ai_chat_messages" DROP COLUMN "content";
ALTER TABLE "ai_chat_messages" DROP COLUMN "structured";
ALTER TABLE "ai_chat_messages" ALTER COLUMN "encryptedContent" SET NOT NULL;
ALTER TABLE "ai_chat_messages"
  ADD CONSTRAINT "ai_chat_messages_content_present_check" CHECK ("encryptedContent" IS NOT NULL);
DROP INDEX IF EXISTS "ai_chat_messages_pending_encryption_idx";

-- Identity: users_phi becomes the only copy.
-- NOTE: "email" is NOT dropped here. NextAuth's Prisma adapter reads it, and
-- taking it out without migrating the adapter first breaks sign-in. Drop it in
-- a follow-up once precondition 4 is genuinely satisfied.
ALTER TABLE "User" DROP COLUMN "firstName";
ALTER TABLE "User" DROP COLUMN "lastName";
ALTER TABLE "User" DROP COLUMN "phone";
ALTER TABLE "User" DROP COLUMN "address";

-- Safety events: ciphertext becomes the only copy.
-- Precondition: `npm run safety:backfill -- --commit` reports "remaining
-- unsealed: 0", and every reader goes through openTriggerMessage().
ALTER TABLE "safety_events" DROP COLUMN "triggerMessage";
ALTER TABLE "safety_events" ALTER COLUMN "encryptedTriggerMessage" SET NOT NULL;

COMMIT;
