-- CreateEnum
CREATE TYPE "ProviderType" AS ENUM ('CLINICAL_THERAPIST', 'PASTORAL_COACH');

-- CreateEnum
CREATE TYPE "CounselingSessionStatus" AS ENUM ('ACTIVE', 'SUSPENDED_BY_USER', 'CLOSED');

-- CreateEnum
CREATE TYPE "MessageSenderClass" AS ENUM ('USER', 'AI', 'HUMAN_PROVIDER');

-- CreateEnum
CREATE TYPE "ClergyPrivilegeStatus" AS ENUM ('UNDETERMINED', 'PROTECTED_BY_ECCLESIASTICAL_BYLAWS', 'WAIVED_BY_COUNSELEE', 'NOT_APPLICABLE');

-- AlterTable
-- Backfills every existing account with its own proxy token. gen_random_uuid()
-- is volatile, so Postgres evaluates it per row on the rewrite; without the
-- default this ADD COLUMN fails outright against a non-empty table.
ALTER TABLE "User" ADD COLUMN     "subjectId" UUID NOT NULL DEFAULT gen_random_uuid();

-- AlterTable
ALTER TABLE "coach_profiles" ADD COLUMN     "counselorId" UUID;

-- CreateTable
CREATE TABLE "users_phi" (
    "id" UUID NOT NULL,
    "userId" TEXT NOT NULL,
    "encryptedRealName" BYTEA NOT NULL,
    "encryptedEmailAddress" BYTEA NOT NULL,
    "encryptedPhoneNumber" BYTEA,
    "emailHmac" TEXT NOT NULL,
    "phoneHmac" TEXT,
    "keyVersion" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "users_phi_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "counselors" (
    "id" UUID NOT NULL,
    "providerType" "ProviderType" NOT NULL,
    "userId" TEXT,
    "firstName" VARCHAR(50) NOT NULL,
    "lastName" VARCHAR(50) NOT NULL,
    "emailAddress" VARCHAR(100) NOT NULL,
    "hourlyRateCents" INTEGER NOT NULL,
    "isApproved" BOOLEAN NOT NULL DEFAULT false,
    "approvedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "counselors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clinical_extensions" (
    "id" UUID NOT NULL,
    "counselorId" UUID NOT NULL,
    "providerType" "ProviderType" NOT NULL DEFAULT 'CLINICAL_THERAPIST',
    "npiNumber" VARCHAR(10) NOT NULL,
    "stateLicensureType" VARCHAR(20) NOT NULL,
    "licenseRegistrationNumber" VARCHAR(50) NOT NULL,
    "licenseState" VARCHAR(2),
    "licenseExpiresOn" DATE,
    "malpracticePolicyNumber" VARCHAR(100) NOT NULL,
    "insuranceCarrierName" VARCHAR(150) NOT NULL,
    "requiresHipaaBaa" BOOLEAN NOT NULL DEFAULT true,
    "baaSignedAt" TIMESTAMPTZ(6),
    "lastVerificationDate" DATE NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "clinical_extensions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pastoral_extensions" (
    "id" UUID NOT NULL,
    "counselorId" UUID NOT NULL,
    "providerType" "ProviderType" NOT NULL DEFAULT 'PASTORAL_COACH',
    "ordinationBodyName" VARCHAR(150) NOT NULL,
    "theologicalDegreeEarned" VARCHAR(100),
    "acbcCertificationNumber" VARCHAR(50),
    "associatedLocalChurchId" UUID,
    "clergyPrivilegeStatus" "ClergyPrivilegeStatus" NOT NULL DEFAULT 'UNDETERMINED',
    "privilegeReviewedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "pastoral_extensions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "counseling_sessions" (
    "id" UUID NOT NULL,
    "subjectId" UUID NOT NULL,
    "counselorId" UUID,
    "providerTypeAtMatch" "ProviderType" NOT NULL,
    "status" "CounselingSessionStatus" NOT NULL DEFAULT 'ACTIVE',
    "openedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "suspendedAt" TIMESTAMPTZ(6),
    "closedAt" TIMESTAMPTZ(6),
    "retentionExpiresAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "counseling_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "counseling_messages" (
    "id" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "senderClassification" "MessageSenderClass" NOT NULL,
    "senderCounselorId" UUID,
    "encryptedContent" BYTEA NOT NULL,
    "keyVersion" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "counseling_messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_phi_userId_key" ON "users_phi"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "users_phi_emailHmac_key" ON "users_phi"("emailHmac");

-- CreateIndex
CREATE INDEX "users_phi_phoneHmac_idx" ON "users_phi"("phoneHmac");

-- CreateIndex
CREATE UNIQUE INDEX "counselors_userId_key" ON "counselors"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "counselors_emailAddress_key" ON "counselors"("emailAddress");

-- CreateIndex
CREATE INDEX "counselors_providerType_isApproved_idx" ON "counselors"("providerType", "isApproved");

-- CreateIndex
CREATE UNIQUE INDEX "counselors_id_providerType_key" ON "counselors"("id", "providerType");

-- CreateIndex
CREATE UNIQUE INDEX "clinical_extensions_counselorId_key" ON "clinical_extensions"("counselorId");

-- CreateIndex
CREATE UNIQUE INDEX "clinical_extensions_npiNumber_key" ON "clinical_extensions"("npiNumber");

-- CreateIndex
CREATE INDEX "clinical_extensions_lastVerificationDate_idx" ON "clinical_extensions"("lastVerificationDate");

-- CreateIndex
CREATE UNIQUE INDEX "clinical_extensions_counselorId_providerType_key" ON "clinical_extensions"("counselorId", "providerType");

-- CreateIndex
CREATE UNIQUE INDEX "pastoral_extensions_counselorId_key" ON "pastoral_extensions"("counselorId");

-- CreateIndex
CREATE INDEX "pastoral_extensions_associatedLocalChurchId_idx" ON "pastoral_extensions"("associatedLocalChurchId");

-- CreateIndex
CREATE UNIQUE INDEX "pastoral_extensions_counselorId_providerType_key" ON "pastoral_extensions"("counselorId", "providerType");

-- CreateIndex
CREATE INDEX "counseling_sessions_subjectId_status_idx" ON "counseling_sessions"("subjectId", "status");

-- CreateIndex
CREATE INDEX "counseling_sessions_counselorId_status_idx" ON "counseling_sessions"("counselorId", "status");

-- CreateIndex
CREATE INDEX "counseling_sessions_status_openedAt_idx" ON "counseling_sessions"("status", "openedAt");

-- CreateIndex
CREATE INDEX "counseling_messages_sessionId_createdAt_idx" ON "counseling_messages"("sessionId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "User_subjectId_key" ON "User"("subjectId");

-- CreateIndex
CREATE UNIQUE INDEX "coach_profiles_counselorId_key" ON "coach_profiles"("counselorId");

-- AddForeignKey
ALTER TABLE "coach_profiles" ADD CONSTRAINT "coach_profiles_counselorId_fkey" FOREIGN KEY ("counselorId") REFERENCES "counselors"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users_phi" ADD CONSTRAINT "users_phi_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "counselors" ADD CONSTRAINT "counselors_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clinical_extensions" ADD CONSTRAINT "clinical_extensions_counselorId_providerType_fkey" FOREIGN KEY ("counselorId", "providerType") REFERENCES "counselors"("id", "providerType") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pastoral_extensions" ADD CONSTRAINT "pastoral_extensions_counselorId_providerType_fkey" FOREIGN KEY ("counselorId", "providerType") REFERENCES "counselors"("id", "providerType") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "counseling_sessions" ADD CONSTRAINT "counseling_sessions_counselorId_fkey" FOREIGN KEY ("counselorId") REFERENCES "counselors"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "counseling_messages" ADD CONSTRAINT "counseling_messages_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "counseling_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ===========================================================================
-- Structural enforcement that Prisma cannot express in schema.prisma.
--
-- Everything above this line is generated. Everything below is the part that
-- makes the separation a guarantee rather than a convention: without it the
-- tables merely *suggest* the right shape, and one buggy write path is enough
-- to put a clinical record on a pastoral counselor.
-- ===========================================================================

-- A clinical extension may only hang off a CLINICAL_THERAPIST, and a pastoral
-- extension only off a PASTORAL_COACH. The composite FK above already ties
-- (counselorId, providerType) to a real counselor row; these CHECKs pin the
-- discriminator, so the pair can only resolve to a counselor of that type.
-- Together they make the wrong pairing unrepresentable.
ALTER TABLE "clinical_extensions"
  ADD CONSTRAINT "clinical_extensions_provider_type_check"
  CHECK ("providerType" = 'CLINICAL_THERAPIST');

ALTER TABLE "pastoral_extensions"
  ADD CONSTRAINT "pastoral_extensions_provider_type_check"
  CHECK ("providerType" = 'PASTORAL_COACH');

-- A counselor gets exactly one extension, never both. The two @unique columns
-- stop duplicates within a table but say nothing across tables; changing
-- providerType on the counselor would otherwise strand the old extension and
-- let a second one be created alongside it.
CREATE OR REPLACE FUNCTION "counselor_extension_is_exclusive"() RETURNS TRIGGER AS $$
BEGIN
  IF TG_TABLE_NAME = 'clinical_extensions' THEN
    IF EXISTS (SELECT 1 FROM "pastoral_extensions" WHERE "counselorId" = NEW."counselorId") THEN
      RAISE EXCEPTION 'counselor % already holds a pastoral extension', NEW."counselorId"
        USING ERRCODE = 'integrity_constraint_violation';
    END IF;
  ELSE
    IF EXISTS (SELECT 1 FROM "clinical_extensions" WHERE "counselorId" = NEW."counselorId") THEN
      RAISE EXCEPTION 'counselor % already holds a clinical extension', NEW."counselorId"
        USING ERRCODE = 'integrity_constraint_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "clinical_extensions_exclusive"
  BEFORE INSERT OR UPDATE ON "clinical_extensions"
  FOR EACH ROW EXECUTE FUNCTION "counselor_extension_is_exclusive"();

CREATE TRIGGER "pastoral_extensions_exclusive"
  BEFORE INSERT OR UPDATE ON "pastoral_extensions"
  FOR EACH ROW EXECUTE FUNCTION "counselor_extension_is_exclusive"();

-- An NPI is ten digits. Storing it as free text is how a typo becomes a
-- credential nobody can verify at audit time.
ALTER TABLE "clinical_extensions"
  ADD CONSTRAINT "clinical_extensions_npi_format_check"
  CHECK ("npiNumber" ~ '^[0-9]{10}$');

-- senderCounselorId is present exactly when the turn came from a human
-- provider, and absent otherwise. Without this a USER turn can be stamped with
-- a counselor id, which misattributes authorship inside a legal record.
ALTER TABLE "counseling_messages"
  ADD CONSTRAINT "counseling_messages_sender_attribution_check"
  CHECK (
    ("senderClassification" = 'HUMAN_PROVIDER' AND "senderCounselorId" IS NOT NULL)
    OR
    ("senderClassification" <> 'HUMAN_PROVIDER' AND "senderCounselorId" IS NULL)
  );

-- Status and its timestamps have to agree. A session reported CLOSED with no
-- closedAt has no defensible retention start date.
ALTER TABLE "counseling_sessions"
  ADD CONSTRAINT "counseling_sessions_status_timestamps_check"
  CHECK (
    ("status" = 'CLOSED' AND "closedAt" IS NOT NULL)
    OR
    ("status" = 'SUSPENDED_BY_USER' AND "suspendedAt" IS NOT NULL)
    OR
    ("status" = 'ACTIVE' AND "closedAt" IS NULL)
  );

-- Rates are integer cents and cannot be negative.
ALTER TABLE "counselors"
  ADD CONSTRAINT "counselors_hourly_rate_check"
  CHECK ("hourlyRateCents" >= 0);

-- A session's counselor must match the provider type frozen at match time, so
-- the legal regime recorded on the session is always the one that actually
-- applied. Enforced by trigger because a CHECK cannot read another table.
CREATE OR REPLACE FUNCTION "counseling_session_provider_type_matches"() RETURNS TRIGGER AS $$
DECLARE
  actual "ProviderType";
BEGIN
  IF NEW."counselorId" IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT "providerType" INTO actual FROM "counselors" WHERE "id" = NEW."counselorId";
  IF actual IS DISTINCT FROM NEW."providerTypeAtMatch" THEN
    RAISE EXCEPTION 'session providerTypeAtMatch (%) does not match counselor % (%)',
      NEW."providerTypeAtMatch", NEW."counselorId", actual
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "counseling_sessions_provider_type_match"
  BEFORE INSERT OR UPDATE ON "counseling_sessions"
  FOR EACH ROW EXECUTE FUNCTION "counseling_session_provider_type_matches"();

-- Only ACTIVE sessions are looked up per subject in the hot path; a partial
-- index keeps that scan proportional to open work rather than to all history.
CREATE INDEX "counseling_sessions_active_by_subject_idx"
  ON "counseling_sessions" ("subjectId")
  WHERE "status" = 'ACTIVE';

-- Credential re-verification sweep for licensed providers only.
CREATE INDEX "clinical_extensions_license_expiry_idx"
  ON "clinical_extensions" ("licenseExpiresOn")
  WHERE "licenseExpiresOn" IS NOT NULL;

-- Documentation that survives the ORM.
COMMENT ON TABLE "users_phi" IS
  'Identity layer. Encrypted PHI, AES-256-GCM. Never joined to render a page. emailHmac is a blind index under a pepper held separately from the encryption key.';
COMMENT ON TABLE "counseling_sessions" IS
  'Clinical/pastoral engagement records. subjectId is a pseudonymous proxy token (User.subjectId) and intentionally carries NO foreign key to User.';
COMMENT ON COLUMN "counseling_sessions"."subjectId" IS
  'Anonymous proxy token. Resolving it to a person requires users_phi and the encryption key, and is an auditable step.';
COMMENT ON TABLE "counseling_messages" IS
  'Human-counseling channel only. The standalone AI assistant writes to ai_chat_messages and never here, so a member who books no counselor generates no clinical record.';
COMMENT ON TABLE "clinical_extensions" IS
  'CLINICAL_THERAPIST providers only. HIPAA, state boards, malpractice.';
COMMENT ON TABLE "pastoral_extensions" IS
  'PASTORAL_COACH providers only. Denominational orders; clergy privilege defaults to UNDETERMINED until affirmatively reviewed.';
