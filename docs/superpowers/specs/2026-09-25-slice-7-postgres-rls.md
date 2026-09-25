# Slice 7 - Postgres Row-Level Security (DB-level user isolation)

Status: PLANNED (hardening; can run after the feature slices, independent of them).
Owner-requested 2026-09-25. Read the roadmap first.

## Review finding (current state, 2026-09-25)
There is NO Postgres RLS in this system. Verified: 0 migrations contain
`ENABLE ROW LEVEL SECURITY` / `CREATE POLICY` / `FORCE ROW LEVEL SECURITY`; no
`current_setting('app.*')` / `SET LOCAL` anywhere; Prisma connects as a single role
via one `DATABASE_URL` (`new PrismaClient()`). User-data isolation is enforced ONLY
at the application layer (per-query `userId`/session scoping, middleware role gates,
PHI envelope-encryption in `users_phi`, pseudonymous `subjectId`, audited reveals).

Goal of this slice: add RLS as DEFENSE-IN-DEPTH at the DB layer so an app bug or SQL
injection cannot read/write another user's rows. The app-layer scoping stays as the
primary control and must NOT be removed.

## Why this is a designed change (not a switch)
The app has legitimate cross-user access that policies must preserve:
- Staff/admin work queues, payroll, beneficiaries, reveals.
- Coaches reading assigned/escalated cases.
- Public community feeds, blog, testimonials, shop (readable broadly).
- Background/service paths (Stripe webhooks, SCIM, cron, backfills) that act system-wide.
Naive `USING (user_id = current_user_id)` would break all of these.

## Architecture (required pieces)
1. Runtime DB role: a dedicated NON-superuser app role for the app connection (RLS does
   not apply to superusers/owners). Keep the migration/owner role with BYPASSRLS for
   migrations and admin scripts. Set `FORCE ROW LEVEL SECURITY` so even the table owner
   is subject to policies in app context.
2. Request context: set transaction-local GUCs per request and run the query in the SAME
   transaction (Prisma pools connections, so the GUC must be set inside the tx that reads):
   - `SELECT set_config('app.user_id', $userId, true);`
   - `SELECT set_config('app.role', $role, true);`
   Provide a `withRls(userId, role, (tx) => ...)` helper in `src/lib/rls.ts` using
   `prisma.$transaction` + `$executeRaw`. Service/system paths use a separate elevated
   client (BYPASSRLS role) explicitly, never by default.
3. Policies per table, using `current_setting('app.user_id', true)` and `app.role`:
   - Owner tables (user's own data): `USING (userId = current_setting('app.user_id', true))`
     for SELECT/INSERT/UPDATE/DELETE.
   - Staff/admin readable: add `OR current_setting('app.role', true) IN ('STAFF','ADMIN','SUPER_ADMIN')`
     where the app already permits it (mirror middleware ROLE_HIERARCHY).
   - Public-readable content (published blog/testimonials/products/events): SELECT policy
     `USING (status = 'PUBLISHED')` or `true` for reads; writes stay owner/role scoped.
   - Coach case access: policy tied to assignment/escalation as the app already gates it.
4. Migrations per [[prisma-migrate-workflow]] (raw SQL for ENABLE RLS + CREATE POLICY;
   Prisma schema cannot express RLS). Classify nothing new (no new models).

## Phasing (highest sensitivity first)
- Phase 1 (do first): the most sensitive user-owned tables - journal entries, ChatRestore
  conversations/messages, covenant case profiles, users_phi (already encrypted; RLS is a
  second layer), contact address, streaks, subscriptions, wallet/ledger.
- Phase 2: content + commerce (posts, comments, orders, testimonials, event registrations,
  support tickets) with public-read policies where applicable.
- Phase 3: everything remaining owner-scoped; audit that service paths use the BYPASSRLS
  client deliberately.

## Verification
- Add integration tests (node env, per [[myvow-test-db-parallel-race]]) that connect as the
  app role with `app.user_id` set to user A and assert user B's rows are invisible for
  SELECT and rejected for UPDATE/DELETE; and that a STAFF `app.role` sees what the app allows.
- Confirm every existing request path runs through `withRls` (grep for direct `prisma.`
  reads outside the helper on RLS-enabled tables) so nothing silently runs with no GUC set
  (a null `app.user_id` must fail closed - policies use `current_setting(..., true)` which
  returns NULL, and `userId = NULL` is false, so unset context sees NOTHING; verify this).
- Load/perf check: interactive transactions per request add overhead - measure.

## Open questions for the owner
- O1. Is a second DB role (app vs. owner/BYPASSRLS) acceptable in the deploy (Azure Postgres)?
  RLS needs the runtime role to be non-superuser.
- O2. Confirm the fail-closed default (unset `app.user_id` => sees nothing) is desired app-wide,
  including for currently-unauthenticated public reads (those must run under a public policy or
  the elevated client).
- O3. Scope: all tables, or start with Phase 1 (PHI + clinical + financial) and expand?
