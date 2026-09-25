-- Ministry plan: a church's doctrinal emphasis, injected into ChatRestore for
-- its members. Additive only; it never overrides safety or scripture checks.
-- The spurious pgvector DROP INDEX from migrate diff is stripped.


-- CreateTable
CREATE TABLE "church_doctrinal_profiles" (
    "id" UUID NOT NULL,
    "churchId" UUID NOT NULL,
    "tradition" VARCHAR(120),
    "guidance" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT false,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "church_doctrinal_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "church_doctrinal_profiles_churchId_key" ON "church_doctrinal_profiles"("churchId");

-- AddForeignKey
ALTER TABLE "church_doctrinal_profiles" ADD CONSTRAINT "church_doctrinal_profiles_churchId_fkey" FOREIGN KEY ("churchId") REFERENCES "churches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

