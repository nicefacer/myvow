-- Slice 7 -- Postgres Row-Level Security, Phase 1 (defense-in-depth).
--
-- Until now, user-data isolation was enforced ONLY at the application layer
-- (per-query userId/session scoping, middleware role gates, users_phi
-- envelope encryption). This migration adds a second, DB-level layer on the
-- most sensitive user-owned tables, so an app bug or SQL injection cannot
-- read or write another user's rows even if the query itself forgot to scope
-- by userId. The app-layer scoping is NOT removed.
--
-- Hand-written (no schema.prisma change -- RLS is not expressible there),
-- per the repo's Prisma migration workflow.
--
-- ============================================================================
-- 1. Runtime app role
-- ============================================================================
-- A dedicated, NON-superuser role for the app's per-request runtime
-- connection (see src/lib/rls.ts). RLS policies do not apply to superusers or
-- to a table's owner unless FORCE ROW LEVEL SECURITY is set (below), and
-- never apply to a role with the BYPASSRLS attribute -- so the runtime role
-- must be neither. The password below is a LOCAL DEV PLACEHOLDER: production
-- must rotate it out-of-band immediately after this migration runs, e.g.
--   ALTER ROLE myvow_app WITH PASSWORD '<secret from the vault>';
-- and point RUNTIME_DATABASE_URL at that role. Never commit the real
-- password to a migration file.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'myvow_app') THEN
    CREATE ROLE myvow_app LOGIN PASSWORD 'change_me_myvow_app_rls_dev_only'
      NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION;
  END IF;
END
$$;

-- The migration/owner role (DATABASE_URL) stays the elevated, RLS-bypassing
-- connection for migrations, admin scripts and deliberate system/service
-- paths (see src/lib/db-elevated.ts) -- explicitly, not by accident. A
-- superuser (local Docker Postgres) already bypasses RLS regardless of this
-- grant. A non-superuser owner (a managed Postgres such as Azure) does NOT
-- automatically bypass a FORCE-RLS table, so this best-effort grant covers
-- that case; if the executing role lacks privilege to alter itself, this
-- degrades to a NOTICE rather than failing the migration -- ops must then
-- grant BYPASSRLS to that role manually before this ships to that
-- environment, or every currently-elevated read/write on the tables below
-- will start returning nothing.
DO $$
BEGIN
  BEGIN
    EXECUTE format('ALTER ROLE %I BYPASSRLS', current_user);
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'Could not ALTER ROLE % BYPASSRLS (insufficient privilege). If % is not a superuser, grant BYPASSRLS to it manually -- otherwise every elevated-client read/write on the Phase-1 RLS tables will see nothing once FORCE ROW LEVEL SECURITY is set.', current_user, current_user;
  END;
END
$$;

-- Broad grants: myvow_app is the intended full app runtime role going
-- forward (see O1 in docs/superpowers/specs/2026-09-25-slice-7-postgres-rls.md),
-- not a role scoped to only the 9 Phase-1 tables -- request handlers wired
-- through withRls() touch many non-RLS tables in the same transaction too, and
-- those need ordinary grants (no policy restricts them; only the tables
-- ENABLEd below are subject to policy).
GRANT USAGE ON SCHEMA public TO myvow_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO myvow_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO myvow_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO myvow_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO myvow_app;

-- ============================================================================
-- 2. Enable + FORCE row level security on the Phase-1 tables
-- ============================================================================
-- FORCE means even the table owner (the migration/DATABASE_URL role, when it
-- is not a superuser and was not granted BYPASSRLS above) is subject to the
-- policies below -- required so the "elevated" path is a deliberate,
-- documented BYPASSRLS grant rather than an accident of table ownership.
ALTER TABLE "journal_entries"          ENABLE ROW LEVEL SECURITY;
ALTER TABLE "journal_entries"          FORCE ROW LEVEL SECURITY;
ALTER TABLE "ai_conversations"         ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ai_conversations"         FORCE ROW LEVEL SECURITY;
ALTER TABLE "ai_chat_messages"         ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ai_chat_messages"         FORCE ROW LEVEL SECURITY;
ALTER TABLE "covenant_case_profiles"   ENABLE ROW LEVEL SECURITY;
ALTER TABLE "covenant_case_profiles"   FORCE ROW LEVEL SECURITY;
ALTER TABLE "users_phi"                ENABLE ROW LEVEL SECURITY;
ALTER TABLE "users_phi"                FORCE ROW LEVEL SECURITY;
ALTER TABLE "streaks"                  ENABLE ROW LEVEL SECURITY;
ALTER TABLE "streaks"                  FORCE ROW LEVEL SECURITY;
ALTER TABLE "covenant_subscriptions"   ENABLE ROW LEVEL SECURITY;
ALTER TABLE "covenant_subscriptions"   FORCE ROW LEVEL SECURITY;
ALTER TABLE "wallets"                  ENABLE ROW LEVEL SECURITY;
ALTER TABLE "wallets"                  FORCE ROW LEVEL SECURITY;
ALTER TABLE "ledger_transactions"      ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ledger_transactions"      FORCE ROW LEVEL SECURITY;

-- ============================================================================
-- 3. Policies
-- ============================================================================
-- All policies read current_setting(<guc>, true) -- the `true` (missing_ok)
-- argument is what makes an unset GUC return NULL instead of raising, and
-- every predicate below compares that NULL with `=`, which is never true.
-- Unset app.user_id / app.role therefore sees NOTHING: fail closed, on
-- purpose (O2). Set by src/lib/rls.ts's withRls() inside the same
-- transaction the query runs in.

-- --- journal_entries: strictly owner-only. No staff/coach exception exists
-- in the app for a member's private journal.
CREATE POLICY journal_entries_owner ON "journal_entries"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

-- --- ai_conversations: strictly owner-only. ChatRestore transcripts are
-- private; staff/coach access to a crisis case goes through
-- covenant_case_profiles (the clinical summary), never the raw transcript.
CREATE POLICY ai_conversations_owner ON "ai_conversations"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

-- --- ai_chat_messages: no userId column of its own -- ownership is via the
-- parent conversation. The EXISTS subquery is itself subject to
-- ai_conversations' own RLS policy (above), so this cannot be used to read
-- around it.
CREATE POLICY ai_chat_messages_owner ON "ai_chat_messages"
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM "ai_conversations" c
      WHERE c.id = "ai_chat_messages"."conversationId"
        AND c."userId" = current_setting('app.user_id', true)
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM "ai_conversations" c
      WHERE c.id = "ai_chat_messages"."conversationId"
        AND c."userId" = current_setting('app.user_id', true)
    )
  );

-- --- covenant_case_profiles: owner, plus the two cross-user reads the app
-- already permits (mirrors middleware ROLE_HIERARCHY):
--   * STAFF/ADMIN/SUPER_ADMIN may SELECT/UPDATE an escalated case (the
--     support work queue: src/lib/reviews/queue.ts listEscalations,
--     src/app/api/admin/escalations/route.ts).
--   * COACH may SELECT a case with a live chat-assistant escalation pending
--     (src/app/api/coach/escalation-reveal/route.ts, and the provider
--     dashboard's escalation list) -- never SUPPORT-sourced escalations,
--     which are staff's, and never once resolved.
-- Multiple PERMISSIVE policies OR together, so a row is visible/writable if
-- ANY of the three applies.
CREATE POLICY covenant_case_profiles_owner ON "covenant_case_profiles"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

CREATE POLICY covenant_case_profiles_staff_escalated ON "covenant_case_profiles"
  FOR SELECT
  USING (
    current_setting('app.role', true) IN ('STAFF', 'ADMIN', 'SUPER_ADMIN')
    AND "escalationStatus" IS NOT NULL
  );

CREATE POLICY covenant_case_profiles_staff_escalated_update ON "covenant_case_profiles"
  FOR UPDATE
  USING (
    current_setting('app.role', true) IN ('STAFF', 'ADMIN', 'SUPER_ADMIN')
    AND "escalationStatus" IS NOT NULL
  )
  WITH CHECK (
    current_setting('app.role', true) IN ('STAFF', 'ADMIN', 'SUPER_ADMIN')
    AND "escalationStatus" IS NOT NULL
  );

CREATE POLICY covenant_case_profiles_coach_chat_escalation ON "covenant_case_profiles"
  FOR SELECT
  USING (
    current_setting('app.role', true) = 'COACH'
    AND "escalationStatus" = 'PENDING'
    AND "escalationSource" = 'CHAT_ASSISTANT'
  );

-- --- users_phi: owner-only defense-in-depth. Already sealed
-- (AES-256-GCM); RLS here is a second layer so a query that bypasses
-- src/lib/identity.ts (the sole sanctioned reader/writer, which uses the
-- elevated client deliberately for both self-display and audited
-- staff/coach reveals) cannot read or write another user's encrypted row.
CREATE POLICY users_phi_owner ON "users_phi"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

-- --- streaks: owner-only.
CREATE POLICY streaks_owner ON "streaks"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

-- --- covenant_subscriptions: owner-only.
CREATE POLICY covenant_subscriptions_owner ON "covenant_subscriptions"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

-- --- wallets: owner-only. (Coaches read their OWN wallet -- self is still
-- "owner" here, whatever their role.)
CREATE POLICY wallets_owner ON "wallets"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

-- --- ledger_transactions: no single userId column -- a row is "owned" by
-- either party to the transaction (senderId, receiverId; both nullable,
-- e.g. a platform-issued TOP_UP has no sender).
CREATE POLICY ledger_transactions_party ON "ledger_transactions"
  FOR ALL
  USING (
    "senderId" = current_setting('app.user_id', true)
    OR "receiverId" = current_setting('app.user_id', true)
  )
  WITH CHECK (
    "senderId" = current_setting('app.user_id', true)
    OR "receiverId" = current_setting('app.user_id', true)
  );
