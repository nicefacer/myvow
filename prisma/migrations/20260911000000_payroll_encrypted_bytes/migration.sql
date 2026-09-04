-- Staff and PayrollRecord PII move from legacy String (iv:tag:data) to the
-- versioned Bytes envelope format. The columns are empty, so drop-and-re-add
-- is the simplest correct type change.
ALTER TABLE "staff" DROP COLUMN "bankAccount";
ALTER TABLE "staff" ADD COLUMN "bankAccount" BYTEA;

ALTER TABLE "staff" DROP COLUMN "taxInfo";
ALTER TABLE "staff" ADD COLUMN "taxInfo" BYTEA;

ALTER TABLE "payroll" DROP COLUMN "deductions";
ALTER TABLE "payroll" ADD COLUMN "deductions" BYTEA NOT NULL;
