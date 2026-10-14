-- CreateTable
CREATE TABLE "weekly_check_ins" (
    "id" UUID NOT NULL,
    "userId" TEXT NOT NULL,
    "weekStart" DATE NOT NULL,
    "emotionalStability" SMALLINT NOT NULL,
    "boundaryConsistency" SMALLINT NOT NULL,
    "communication" SMALLINT NOT NULL,
    "spiritualPractice" SMALLINT NOT NULL,
    "hope" SMALLINT NOT NULL,
    "encryptedNote" BYTEA,
    "keyVersion" INTEGER NOT NULL DEFAULT 2,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "weekly_check_ins_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "weekly_check_ins_userId_weekStart_key" ON "weekly_check_ins"("userId", "weekStart");

-- AddForeignKey
ALTER TABLE "weekly_check_ins" ADD CONSTRAINT "weekly_check_ins_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Scores are 1..5; a week starts on a Monday.
ALTER TABLE "weekly_check_ins" ADD CONSTRAINT "weekly_check_ins_scores_range" CHECK (
  "emotionalStability" BETWEEN 1 AND 5 AND "boundaryConsistency" BETWEEN 1 AND 5
  AND "communication" BETWEEN 1 AND 5 AND "spiritualPractice" BETWEEN 1 AND 5
  AND "hope" BETWEEN 1 AND 5
);
ALTER TABLE "weekly_check_ins" ADD CONSTRAINT "weekly_check_ins_week_monday" CHECK (EXTRACT(ISODOW FROM "weekStart") = 1);

-- Row level security: strictly owner-only, same as journal_entries
-- (20260925120000_postgres_rls_phase1). Read and written through withRls.
ALTER TABLE "weekly_check_ins" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "weekly_check_ins" FORCE ROW LEVEL SECURITY;
CREATE POLICY weekly_check_ins_owner ON "weekly_check_ins"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));
