-- Records the result of an NPI check against the national registry (NPPES)
-- on a clinical provider. Written by src/lib/verification/clinical.ts.
-- The spurious pgvector DROP INDEX that migrate diff emits is stripped.


-- AlterTable
ALTER TABLE "clinical_extensions" ADD COLUMN     "npiVerificationDetail" TEXT,
ADD COLUMN     "npiVerificationStatus" VARCHAR(20);

