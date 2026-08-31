-- Screening decisions from src/lib/prompt-firewall.ts.
--
-- No message text and no userId, by design: recording what someone typed
-- would manufacture exactly the discoverable record this control exists to
-- avoid, and keying on subjectId keeps identity decoupled from activity.

-- CreateTable
CREATE TABLE "firewall_events" (
    "id" UUID NOT NULL,
    "subjectId" UUID,
    "verdictKind" VARCHAR(20) NOT NULL,
    "ruleId" VARCHAR(60) NOT NULL,
    "route" VARCHAR(80) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "firewall_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "firewall_events_verdictKind_createdAt_idx" ON "firewall_events"("verdictKind", "createdAt");

-- CreateIndex
CREATE INDEX "firewall_events_subjectId_createdAt_idx" ON "firewall_events"("subjectId", "createdAt");
