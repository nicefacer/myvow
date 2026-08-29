-- AlterTable
ALTER TABLE "coach_applications" ADD COLUMN     "acceptedTakeRate" INTEGER,
ADD COLUMN     "clinicalSpecialties" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "designation" TEXT,
ADD COLUMN     "escrowAccepted" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "gridlockApproach" TEXT,
ADD COLUMN     "licenseNumber" TEXT,
ADD COLUMN     "licenseState" TEXT,
ADD COLUMN     "networks" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "privateOfficeCertified" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "theologyFramework" TEXT;

