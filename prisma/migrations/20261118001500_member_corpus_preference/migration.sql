-- Which contributed libraries one member's assistant may draw on.
--
-- The product decision 20261114120000 deliberately left open, now recorded as
-- data: a member CHOOSES which fellowship libraries they want, and their own
-- congregation's fellowship is the default.
--
-- Reach is resolved in src/lib/knowledge/reach.ts as
--
--     (the church's fellowship, unless explicitly switched off)
--   U (every fellowship the member explicitly switched on)
--
-- which is why `enabled` is a column rather than the row's presence being the
-- signal. Switching your own congregation's library OFF has to be
-- expressible, and under a presence-only design the way to express it would
-- be to delete the row -- which is exactly how it would silently come back.
--
-- Keyed on the pseudonymous subject token, like every other row read during an
-- AI turn. No foreign key to User: the answer path holds the subject and has
-- no business joining the user table to decide what it may read.
CREATE TABLE "member_corpus_preferences" (
    "id" UUID NOT NULL,
    "subjectId" UUID NOT NULL,
    "denominationId" UUID NOT NULL,
    "enabled" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "member_corpus_preferences_pkey" PRIMARY KEY ("id")
);

-- One row per member per library: two rows would make "may I read this"
-- depend on query order, the same reasoning as the one-live-grant index.
CREATE UNIQUE INDEX "member_corpus_preferences_subjectId_denominationId_key"
    ON "member_corpus_preferences"("subjectId", "denominationId");

-- The read the answer path makes on every turn.
CREATE INDEX "member_corpus_preferences_subjectId_enabled_idx"
    ON "member_corpus_preferences"("subjectId", "enabled");

ALTER TABLE "member_corpus_preferences"
    ADD CONSTRAINT "member_corpus_preferences_denominationId_fkey"
    FOREIGN KEY ("denominationId") REFERENCES "denominations"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

-- Row-level security: ENABLE + FORCE, no permissive policy, which denies the
-- restricted myvow_app role outright. The answer path and the settings page
-- both read this on the elevated connection, so no withRls() call site touches
-- it; registered in RLS_ELEVATED_ONLY (src/lib/security/rls-coverage.ts).
ALTER TABLE "member_corpus_preferences" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "member_corpus_preferences" FORCE  ROW LEVEL SECURITY;
