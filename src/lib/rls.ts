import { PrismaClient, type Prisma } from '@prisma/client'

/**
 * Postgres row-level security, Phase 1 (see
 * prisma/migrations/20260925120000_postgres_rls_phase1 and
 * docs/superpowers/specs/2026-09-25-slice-7-postgres-rls.md).
 *
 * `withRls` is the ONLY sanctioned way a request handler should read or
 * write a Phase-1 table (journal_entries, ai_conversations,
 * ai_chat_messages, covenant_case_profiles, users_phi, streaks,
 * covenant_subscriptions, wallets, ledger_transactions) on behalf of one
 * authenticated user. Everything else -- system/service work, admin
 * cross-user aggregates, utilities too broadly called to safely thread a
 * transaction through in this pass -- goes through the elevated client
 * (src/lib/db-elevated.ts) deliberately, never this one.
 */

const globalForRls = globalThis as unknown as { rlsPrisma?: PrismaClient; rlsPrismaFor?: string }

/**
 * The connection string for the restricted runtime role.
 *
 * Deliberately derived from `DATABASE_URL` rather than an independent
 * `RUNTIME_DATABASE_URL` for the database/host/port -- only the
 * credentials differ (`RUNTIME_DB_USER`/`RUNTIME_DB_PASSWORD`, defaulting to
 * the `myvow_app` role created by this slice's migration). This is what
 * makes the repo's established test convention ("repoint DATABASE_URL to
 * myvow_test, then require") keep working with no changes to any existing
 * *.integration.test.ts file: whichever database DATABASE_URL currently
 * names, the restricted role connects to that same one. An independent full
 * URL was tried first and broke every pre-existing integration test that
 * touches a Phase-1 route -- they repointed DATABASE_URL to myvow_test but
 * had no reason to know about a second variable, so withRls silently kept
 * hitting the dev database underneath a correctly-repointed test.
 *
 * `RUNTIME_DATABASE_URL` remains as an escape hatch for a deploy where the
 * runtime role genuinely lives behind a different host (e.g. a read
 * replica) -- set it to override this derivation entirely.
 */
let warnedNoRuntimeRole = false

export function runtimeDatabaseUrl(): string {
  if (process.env.RUNTIME_DATABASE_URL) return process.env.RUNTIME_DATABASE_URL
  const base = process.env.DATABASE_URL
  if (!base) throw new Error('DATABASE_URL is not set.')
  const password = process.env.RUNTIME_DB_PASSWORD
  if (!password) {
    // Production MUST run RLS under the restricted, non-BYPASSRLS role: without
    // it, RLS is not actually enforced, so refuse to start silently unprotected.
    if (process.env.NODE_ENV === 'production') {
      throw new Error(
        'RUNTIME_DB_PASSWORD is not set (needed to connect as the restricted myvow_app role in production -- see the Slice 7 spec / .env).'
      )
    }
    // Dev/test: fall back to the DATABASE_URL role so the app runs without
    // provisioning the myvow_app role. Local Postgres runs as a superuser, which
    // bypasses RLS regardless -- policies are defense-in-depth on top of the
    // app's own userId scoping, so this is safe locally. Set RUNTIME_DB_PASSWORD
    // (and the myvow_app role) to exercise real RLS enforcement in dev/tests.
    if (!warnedNoRuntimeRole) {
      warnedNoRuntimeRole = true
      console.warn(
        '[rls] RUNTIME_DB_PASSWORD not set — using the DATABASE_URL role (RLS not enforced locally). Set it to test the restricted myvow_app role.'
      )
    }
    return base
  }
  const user = process.env.RUNTIME_DB_USER || 'myvow_app'
  const url = new URL(base)
  url.username = user
  url.password = password
  return url.toString()
}

function rlsClient(): PrismaClient {
  const url = runtimeDatabaseUrl()
  // Rebuild if a caller (typically a test that repoints DATABASE_URL after
  // this module's first use) changed which database the derived URL points
  // at. Comparing the full URL, not just presence, is what makes that safe.
  if (!globalForRls.rlsPrisma || globalForRls.rlsPrismaFor !== url) {
    globalForRls.rlsPrisma = new PrismaClient({ datasources: { db: { url } } })
    globalForRls.rlsPrismaFor = url
  }
  return globalForRls.rlsPrisma
}

/**
 * The values `app.role` is set to. Mirrors `Role` in schema.prisma /
 * `ROLE_HIERARCHY` in src/middleware.ts -- kept as a plain string union
 * (rather than importing the Prisma enum) so callers with a session role
 * of unknown shape don't need a cast, and so policies can be written
 * against 'GUEST' too (a value the app's Role enum shares).
 */
export type RlsRole = 'GUEST' | 'MEMBER' | 'VOLUNTEER' | 'COACH' | 'STAFF' | 'ADMIN' | 'SUPER_ADMIN'

/**
 * Runs `fn` inside one transaction, on a connection authenticated as the
 * restricted `myvow_app` role, with the Postgres session GUC
 * `request.jwt.claims` set for that transaction's duration via
 * `set_config(..., true)` (transaction-local, per Postgres semantics -- it
 * does not leak to the next transaction on a pooled connection).
 *
 * Slice 8: this used to set two plain GUCs (`app.user_id`, `app.role`).
 * It now sets the single `request.jwt.claims` GUC as a JSON object
 * (`sub`, `role`, `app_role`) instead, because that is the GUC Supabase's
 * own PostgREST/Storage API sets from a real end-user JWT -- so the exact
 * same RLS policy SQL applies whether a query comes through Prisma (here)
 * or through Supabase's own API with the user's own Supabase session token.
 * `public.request_user_id()`/`public.request_app_role()` (see the RLS
 * migration) read this GUC; policies do NOT call Supabase's own
 * `auth.uid()` -- see that migration's comment for why (our `User.id` is a
 * cuid, not a `uuid`, and `auth.uid()` casts to `uuid`).
 *
 * The GUC-setting query and every query `fn` runs MUST share this one
 * transaction. Prisma pools connections between separate top-level queries,
 * so `SET LOCAL`/`set_config` on one query and a read on the next can land
 * on a different physical connection with no GUC set -- which the
 * fail-closed policies then correctly read as an unset, anonymous context
 * and show nothing. That is not a bug in the policies; it is why this
 * helper exists, so nobody sets the GUC beside a query instead of around it.
 *
 * `userId`/`role` missing or empty still runs `fn` -- `sub`/`app_role` are
 * set to '' (not omitted), which happens to satisfy the SAME fail-closed
 * behavior as truly unset (`'' = "userId"` is never true for a real cuid),
 * matching an unauthenticated caller: sees nothing, on every RLS table,
 * rather than throwing before the query it was headed to even had a chance
 * to be scoped correctly.
 */
export async function withRls<T>(
  userId: string | null | undefined,
  role: RlsRole | (string & {}) | null | undefined,
  fn: (tx: Prisma.TransactionClient) => Promise<T>
): Promise<T> {
  const client = rlsClient()
  const claims = JSON.stringify({
    sub: userId ?? '',
    role: userId ? 'authenticated' : 'anon',
    app_role: role ?? '',
  })
  return client.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('request.jwt.claims', ${claims}, true)`
    return fn(tx)
  })
}
