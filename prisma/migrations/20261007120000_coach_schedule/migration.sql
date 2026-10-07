-- CreateEnum
CREATE TYPE "AppointmentStatus" AS ENUM ('SCHEDULED', 'CANCELLED', 'COMPLETED');

-- CreateTable
CREATE TABLE "coach_availability" (
    "id" TEXT NOT NULL,
    "coachUserId" TEXT NOT NULL,
    "dayOfWeek" INTEGER NOT NULL,
    "startMinutes" INTEGER NOT NULL,
    "endMinutes" INTEGER NOT NULL,
    "timezone" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "coach_availability_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coach_time_off" (
    "id" TEXT NOT NULL,
    "coachUserId" TEXT NOT NULL,
    "startAt" TIMESTAMP(3) NOT NULL,
    "endAt" TIMESTAMP(3) NOT NULL,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "coach_time_off_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coach_appointments" (
    "id" TEXT NOT NULL,
    "coachUserId" TEXT NOT NULL,
    "clientUserId" TEXT,
    "clientLabel" TEXT,
    "title" TEXT NOT NULL,
    "startAt" TIMESTAMP(3) NOT NULL,
    "endAt" TIMESTAMP(3) NOT NULL,
    "notes" TEXT,
    "meetingLink" TEXT,
    "location" TEXT,
    "status" "AppointmentStatus" NOT NULL DEFAULT 'SCHEDULED',
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "coach_appointments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "coach_availability_coachUserId_idx" ON "coach_availability"("coachUserId");

-- CreateIndex
CREATE INDEX "coach_time_off_coachUserId_startAt_idx" ON "coach_time_off"("coachUserId", "startAt");

-- CreateIndex
CREATE INDEX "coach_appointments_coachUserId_startAt_idx" ON "coach_appointments"("coachUserId", "startAt");

-- CreateIndex
CREATE INDEX "coach_appointments_clientUserId_startAt_idx" ON "coach_appointments"("clientUserId", "startAt");

-- AddForeignKey
ALTER TABLE "coach_availability" ADD CONSTRAINT "coach_availability_coachUserId_fkey" FOREIGN KEY ("coachUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coach_time_off" ADD CONSTRAINT "coach_time_off_coachUserId_fkey" FOREIGN KEY ("coachUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coach_appointments" ADD CONSTRAINT "coach_appointments_coachUserId_fkey" FOREIGN KEY ("coachUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coach_appointments" ADD CONSTRAINT "coach_appointments_clientUserId_fkey" FOREIGN KEY ("clientUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coach_appointments" ADD CONSTRAINT "coach_appointments_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CHECK constraints (not expressible in schema.prisma)
ALTER TABLE "coach_availability" ADD CONSTRAINT "coach_availability_minutes_check"
  CHECK ("startMinutes" >= 0 AND "endMinutes" <= 1440 AND "endMinutes" > "startMinutes");

ALTER TABLE "coach_availability" ADD CONSTRAINT "coach_availability_day_check"
  CHECK ("dayOfWeek" >= 0 AND "dayOfWeek" <= 6);

ALTER TABLE "coach_time_off" ADD CONSTRAINT "coach_time_off_range_check"
  CHECK ("endAt" > "startAt");

ALTER TABLE "coach_appointments" ADD CONSTRAINT "coach_appointments_range_check"
  CHECK ("endAt" > "startAt");
