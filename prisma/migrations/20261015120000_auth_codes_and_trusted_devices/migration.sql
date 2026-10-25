-- CreateEnum
CREATE TYPE "AuthCodePurpose" AS ENUM ('LOGIN', 'STEP_UP');

-- DropForeignKey
ALTER TABLE "authenticators" DROP CONSTRAINT "authenticators_userId_fkey";

-- DropForeignKey
ALTER TABLE "passkey_credentials" DROP CONSTRAINT "passkey_credentials_userId_fkey";

-- AlterTable
-- passkeyVerifiedAt becomes stepUpVerifiedAt by RENAME, not drop-and-add, so
-- live timestamps survive. (Prisma's diff emits a drop plus an add; that would
-- discard them.) loginVerifiedAt is new and starts null: members re-verify once
-- with a code at their next login.
ALTER TABLE "User" RENAME COLUMN "passkeyVerifiedAt" TO "stepUpVerifiedAt";

ALTER TABLE "User" DROP COLUMN "webauthnChallenge",
ADD COLUMN     "loginVerifiedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "coach_users" DROP COLUMN "currentChallenge",
DROP COLUMN "passkeyEnabled";

-- DropTable
DROP TABLE "authenticators";

-- DropTable
DROP TABLE "passkey_credentials";

-- CreateTable
CREATE TABLE "auth_codes" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "purpose" "AuthCodePurpose" NOT NULL,
    "codeHash" TEXT NOT NULL,
    "channels" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "auth_codes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "trusted_devices" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "label" TEXT,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "trusted_devices_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "auth_codes_userId_purpose_createdAt_idx" ON "auth_codes"("userId", "purpose", "createdAt");

-- CreateIndex
CREATE INDEX "auth_codes_expiresAt_idx" ON "auth_codes"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "trusted_devices_tokenHash_key" ON "trusted_devices"("tokenHash");

-- CreateIndex
CREATE INDEX "trusted_devices_userId_idx" ON "trusted_devices"("userId");

-- AddForeignKey
ALTER TABLE "auth_codes" ADD CONSTRAINT "auth_codes_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trusted_devices" ADD CONSTRAINT "trusted_devices_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

