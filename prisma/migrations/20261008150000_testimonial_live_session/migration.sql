-- CreateEnum
CREATE TYPE "TestimonialSessionStatus" AS ENUM ('SCHEDULED', 'LIVE', 'ENDED');

-- CreateTable
CREATE TABLE "testimonial_live_sessions" (
    "id" TEXT NOT NULL,
    "hostUserId" TEXT NOT NULL,
    "coachProfileId" TEXT,
    "title" TEXT,
    "status" "TestimonialSessionStatus" NOT NULL DEFAULT 'SCHEDULED',
    "scheduledAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "testimonial_live_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "testimonial_session_invites" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "testimonial_session_invites_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "testimonial_live_sessions_hostUserId_status_idx" ON "testimonial_live_sessions"("hostUserId", "status");

-- CreateIndex
CREATE INDEX "testimonial_session_invites_userId_idx" ON "testimonial_session_invites"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "testimonial_session_invites_sessionId_userId_key" ON "testimonial_session_invites"("sessionId", "userId");

-- AddForeignKey
ALTER TABLE "testimonial_live_sessions" ADD CONSTRAINT "testimonial_live_sessions_hostUserId_fkey" FOREIGN KEY ("hostUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "testimonial_live_sessions" ADD CONSTRAINT "testimonial_live_sessions_coachProfileId_fkey" FOREIGN KEY ("coachProfileId") REFERENCES "coach_profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "testimonial_session_invites" ADD CONSTRAINT "testimonial_session_invites_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "testimonial_live_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "testimonial_session_invites" ADD CONSTRAINT "testimonial_session_invites_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

