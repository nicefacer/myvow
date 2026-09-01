-- Church tenancy.
--
-- Makes two already-reserved columns real:
-- pastoral_extensions.associatedLocalChurchId and
-- discount_codes.ownerChurchId, both of which existed as bare uuids with
-- nothing to point at.
--
-- church_memberships keys on userId rather than subjectId, deliberately: a
-- roster is a list of named people. It is safe because the clinical tables
-- key on subjectId with no foreign key back to User, so no join path exists
-- from a membership to a counseling record.
-- CreateEnum
CREATE TYPE "ChurchMemberRole" AS ENUM ('MEMBER', 'LEADER', 'ADMIN');

-- CreateEnum
CREATE TYPE "ChurchMemberStatus" AS ENUM ('INVITED', 'ACTIVE', 'REMOVED');

-- CreateTable
CREATE TABLE "churches" (
    "id" UUID NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "slug" VARCHAR(80) NOT NULL,
    "city" VARCHAR(120),
    "region" VARCHAR(120),
    "country" VARCHAR(2),
    "contactEmail" VARCHAR(200),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "churches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "church_memberships" (
    "id" UUID NOT NULL,
    "churchId" UUID NOT NULL,
    "userId" TEXT NOT NULL,
    "role" "ChurchMemberRole" NOT NULL DEFAULT 'MEMBER',
    "status" "ChurchMemberStatus" NOT NULL DEFAULT 'INVITED',
    "invitedByUserId" TEXT,
    "invitedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acceptedAt" TIMESTAMPTZ(6),
    "inviteToken" VARCHAR(64),

    CONSTRAINT "church_memberships_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "churches_slug_key" ON "churches"("slug");

-- CreateIndex
CREATE INDEX "churches_isActive_slug_idx" ON "churches"("isActive", "slug");

-- CreateIndex
CREATE UNIQUE INDEX "church_memberships_inviteToken_key" ON "church_memberships"("inviteToken");

-- CreateIndex
CREATE INDEX "church_memberships_churchId_status_idx" ON "church_memberships"("churchId", "status");

-- CreateIndex
CREATE INDEX "church_memberships_userId_status_idx" ON "church_memberships"("userId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "church_memberships_churchId_userId_key" ON "church_memberships"("churchId", "userId");

-- AddForeignKey
ALTER TABLE "pastoral_extensions" ADD CONSTRAINT "pastoral_extensions_associatedLocalChurchId_fkey" FOREIGN KEY ("associatedLocalChurchId") REFERENCES "churches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "discount_codes" ADD CONSTRAINT "discount_codes_ownerChurchId_fkey" FOREIGN KEY ("ownerChurchId") REFERENCES "churches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "church_memberships" ADD CONSTRAINT "church_memberships_churchId_fkey" FOREIGN KEY ("churchId") REFERENCES "churches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "church_memberships" ADD CONSTRAINT "church_memberships_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

