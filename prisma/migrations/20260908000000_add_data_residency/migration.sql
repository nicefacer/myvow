-- Data residency seam.
--
-- This is NOT compliance. No bytes move. Residency means data physically
-- sitting in a jurisdiction, and tagging a row in a Virginia database as
-- belonging to Africa satisfies nothing under Kenya's DPA.
--
-- What it buys: knowing which rows would have to move, and a guard against
-- code that assumes one database. residencyCountry is the legal fact;
-- dataRegion is where the bytes are. They are separate because storing a
-- Kenyan user's data in Johannesburg is still a cross-border transfer.

-- CreateEnum
CREATE TYPE "DataRegion" AS ENUM ('US_EAST', 'AFRICA_SOUTH');

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "dataRegion" "DataRegion" NOT NULL DEFAULT 'US_EAST',
ADD COLUMN     "residencyCountry" VARCHAR(2);

-- CreateIndex
CREATE INDEX "User_dataRegion_idx" ON "User"("dataRegion");

