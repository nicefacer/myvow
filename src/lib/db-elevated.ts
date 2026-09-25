import { prisma } from '@/lib/prisma'

/**
 * The elevated, RLS-bypassing database client for system and service work:
 * Stripe webhooks, SCIM, cron, backfills, admin cross-user aggregates, and
 * the audited identity.ts gateway (src/lib/identity.ts already defaults its
 * `client` parameter to the singleton this re-exports).
 *
 * It is the SAME connection application code has always used -- `prisma`,
 * authenticated via `DATABASE_URL`, the migration/owner role. That role is
 * granted BYPASSRLS by prisma/migrations/20260925120000_postgres_rls_phase1
 * (a superuser, as local dev Postgres runs as, already bypasses RLS
 * regardless), so every read/write against it -- migrated to this name or
 * not -- ignores the row-level-security policies on the Phase-1 tables.
 *
 * This file exists so that choice is a NAME, not an accident of which
 * connection happens to own the tables: importing `prismaElevated` instead
 * of `prisma` for a Phase-1 table (journal_entries, ai_conversations,
 * ai_chat_messages, covenant_case_profiles, users_phi, streaks,
 * covenant_subscriptions, wallets, ledger_transactions) is a deliberate,
 * grep-able statement that the path is trusted to see every user's rows
 * because the app layer already gates it (a staff/admin dashboard, a
 * background job, or a utility whose every call site is itself
 * userId-scoped) -- not because nobody set up the alternative.
 *
 * Never use this for a request path driven directly by one authenticated
 * user's own data unless converting that path to `withRls` (src/lib/rls.ts)
 * was assessed and deliberately deferred -- see the Slice 7 PR description
 * for the list of paths still on this client and why.
 */
export const prismaElevated = prisma
