-- The numbers behind burn rate that MyVow cannot observe about itself.
--
-- The FinanceReport page computes revenue, gross and net margin, CAC, LTV,
-- burn rate and the cash conversion cycle. Most inputs are measured from
-- existing tables. A handful cannot be, because there is no general ledger and
-- no accounts-payable table here: the cloud bill, the inference bill, ad
-- spend, tooling, professional services, and the bank balance. Those started
-- life as constants in src/lib/analytics/finance-metrics.ts, which meant the
-- only way to correct a burn rate was a code change and a deploy.
--
-- Two tables, kept apart because they answer different questions:
--
--   finance_input_sets      what we expect to spend each month (versioned)
--   cash_position_snapshots what the bank actually said on a date (observed)
--
-- Burn rate is then reported twice -- derived from the inputs, and measured
-- from the movement between two snapshots -- and the variance between them is
-- the point. It says an assumption has drifted, which a single hardcoded
-- constant could never reveal.
--
-- Hand-written rather than taken from `migrate diff` verbatim: the CHECK
-- constraints below are invisible to schema.prisma and would be lost on the
-- next diff if they lived anywhere else (docs/schema-changes.md).

-- CreateTable
CREATE TABLE "finance_input_sets" (
    "id" UUID NOT NULL,
    "cashOnHandCents" INTEGER NOT NULL,
    "monthlyInfrastructureCents" INTEGER NOT NULL,
    "monthlyToolingCents" INTEGER NOT NULL,
    "monthlyMarketingSpendCents" INTEGER NOT NULL,
    "monthlyProfessionalServicesCents" INTEGER NOT NULL,
    "aiCostPerConversationMicros" INTEGER NOT NULL,
    "payrollSalesMarketingShareBps" INTEGER NOT NULL,
    "physicalGoodsCogsRatioBps" INTEGER NOT NULL,
    "supplierPaymentTermDays" INTEGER NOT NULL,
    "effectiveFrom" TIMESTAMPTZ(6) NOT NULL,
    "retiredAt" TIMESTAMPTZ(6),
    "changedByUserId" TEXT,
    "note" VARCHAR(300),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "finance_input_sets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cash_position_snapshots" (
    "id" UUID NOT NULL,
    "observedOn" DATE NOT NULL,
    "cashOnHandCents" INTEGER NOT NULL,
    "recordedByUserId" TEXT,
    "note" VARCHAR(300),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "cash_position_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "finance_input_sets_retiredAt_effectiveFrom_idx" ON "finance_input_sets"("retiredAt", "effectiveFrom");

-- CreateIndex
CREATE UNIQUE INDEX "cash_position_snapshots_observedOn_key" ON "cash_position_snapshots"("observedOn");

-- CreateIndex
CREATE INDEX "cash_position_snapshots_observedOn_idx" ON "cash_position_snapshots"("observedOn");

-- Sanity bounds on every entered figure.
--
-- These are not business rules, they are typo guards, and they are in the
-- database rather than only in the Zod schema for one reason: a wrong value
-- here silently changes runway, both margins and the LTV:CAC ratio on a page
-- people make funding decisions from. A fat-fingered extra zero on the cloud
-- bill would move gross margin by tens of points and nothing on the page would
-- look broken. The application validates the same bounds; this is the floor
-- under a bad script, a psql session, or a future route that forgets.
--
-- No upper bound on cash: a large balance is good news and should never be
-- refused. Negative is rejected, because an overdrawn operating account is not
-- a case this reporting handles -- runway would be negative and meaningless.
ALTER TABLE "finance_input_sets"
  ADD CONSTRAINT "finance_input_sets_non_negative" CHECK (
    "cashOnHandCents" >= 0
    AND "monthlyInfrastructureCents" >= 0
    AND "monthlyToolingCents" >= 0
    AND "monthlyMarketingSpendCents" >= 0
    AND "monthlyProfessionalServicesCents" >= 0
    AND "aiCostPerConversationMicros" >= 0
  ),
  -- Shares are basis points of a whole: 0 to 10000. Above 10000 means someone
  -- typed a percentage into a bps field, which would make sales payroll
  -- several times total payroll.
  ADD CONSTRAINT "finance_input_sets_shares_in_range" CHECK (
    "payrollSalesMarketingShareBps" BETWEEN 0 AND 10000
    AND "physicalGoodsCogsRatioBps" BETWEEN 0 AND 10000
  ),
  -- A supplier term beyond a year is not a payment term, and DPO above 365
  -- days would drive the cash conversion cycle deeply and falsely negative.
  ADD CONSTRAINT "finance_input_sets_supplier_term_in_range" CHECK (
    "supplierPaymentTermDays" BETWEEN 0 AND 365
  ),
  -- A version cannot be retired before it took effect: burn rate for a window
  -- is read from the version live during it, and an inverted pair would make
  -- that window match either both versions or neither.
  ADD CONSTRAINT "finance_input_sets_retired_after_effective" CHECK (
    "retiredAt" IS NULL OR "retiredAt" >= "effectiveFrom"
  );

ALTER TABLE "cash_position_snapshots"
  ADD CONSTRAINT "cash_position_snapshots_non_negative" CHECK ("cashOnHandCents" >= 0);

-- At most one live version, enforced where it cannot be raced.
--
-- The route retires the current row and inserts the new one inside a
-- transaction holding an advisory lock, as /api/admin/platform-fee does. This
-- is the guarantee underneath that: two admins saving at the same moment, or a
-- retry that lands twice, cannot leave two rows with retiredAt IS NULL. The
-- engine reads "the live version" as a single row, and two of them would make
-- which assumptions produced a given report depend on query order.
CREATE UNIQUE INDEX "finance_input_sets_one_live" ON "finance_input_sets"(("retiredAt" IS NULL))
  WHERE "retiredAt" IS NULL;
