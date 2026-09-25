# Slice 8 - Supabase migration (DB + hybrid auth + Storage + system-wide RLS)

Status: PLANNED - HIGH RISK. Needs owner sign-off on the architecture + Supabase secrets before
implementation. Read the roadmap first. Owner-confirmed 2026-09-25.

## Goal (owner)
Move ALL database to Supabase (Postgres, US-East region near the Contabo US-East app). Use Supabase
Auth ALONGSIDE the existing passkey/next-auth login (do NOT remove passkeys). Use Supabase Storage
(replace Azure Blob). Keep Prisma and the PHI envelope encryption. Enforce system-wide RLS.

## Architecture (recommended; the sign-off decisions are at the bottom)

### 1. Database
- Supabase Postgres. Prisma:
  - `DATABASE_URL` = Supabase **pooled** connection (pgBouncer, port 6543, `?pgbouncer=true&connection_limit=1`).
  - `DIRECT_URL` = Supabase **direct** connection (port 5432) for `prisma migrate deploy`.
- Enable required extensions on Supabase: `pgvector` (repo uses it), `pgcrypto` if referenced.
- pgBouncer transaction mode is compatible with our `withRls` because it uses `SET LOCAL ... ` inside
  a single transaction (transaction-scoped), not session-level SET.

### 2. Hybrid auth (KEEP passkeys; ADD Supabase identity for RLS/storage)
- next-auth + passkey login stays exactly as-is (the passkey ceremony remains the second factor).
- Bridge: give every app User a Supabase identity whose **id == our `User.id`** (provision via
  `supabase.auth.admin.createUser` with a fixed id, or a `supabase_uid` mapping column - see O2). This
  makes `auth.uid()` equal our user id everywhere.
- Two access paths, both resolving to the same identity:
  - **Prisma path (the app's main data layer):** `withRls(userId, role, tx)` sets, inside the tx,
    `SELECT set_config('request.jwt.claims', json_build_object('sub', userId, 'role','authenticated',
    'app_role', role)::text, true)`. Supabase's `auth.uid()` reads `request.jwt.claims->>'sub'`, so
    policies keyed on `auth.uid()` work through Prisma with no Supabase JWT needed.
  - **Supabase client path (Storage, optional Realtime):** after next-auth login, mint a short-lived
    Supabase access token (sign a JWT with the project's JWT secret: `sub=User.id`, `role=authenticated`)
    server-side and hand it to the Supabase client for storage/realtime calls. Never expose the JWT
    secret or service_role to the browser.
- **Elevated / BYPASSRLS path:** `prismaElevated` connects as a role that bypasses RLS (Supabase
  `postgres`/`service_role`-equivalent), for system work (Stripe webhooks, SCIM, cron, backfills,
  admin dashboards, identity.ts, the chat pipeline). Used deliberately, never by default.

### 3. RLS - system-wide, keyed on auth.uid()
- Rework the Phase-1 policies (branch `slice-7-postgres-rls`, currently `current_setting('app.user_id')`)
  to `auth.uid()::text = "userId"`; the staff/coach branches read `request.jwt.claims->>'app_role'`.
  `withRls` sets both `sub` and `app_role` as above, so no policy loses its cross-user rules.
- Extend RLS to ALL remaining user-data tables (the deferred Phase-2/3 set):
  - Owner-scoped writes/reads: `auth.uid()::text = "userId"` (or the owning FK).
  - PUBLIC content readable by anyone: SELECT policy `USING (status = 'PUBLISHED')` (or `true`) on
    blog_posts, products, events, testimonials, published community posts; writes stay owner/role scoped.
  - Staff/coach/admin cross-user reads via `request.jwt.claims->>'app_role' IN (...)` mirroring middleware.
  - New slice tables (support tickets/messages, testimonials, community, groups, friends, orders,
    event_registrations, program listings, promotion requests) all get policies.
- FORCE ROW LEVEL SECURITY on every RLS table so the table owner is also subject to policies.
- Fail-closed: unset claims => `auth.uid()` is NULL => owner policies match nothing. Public pages must
  therefore run under the public SELECT policy or the elevated client (audit every unauthenticated read).

### 4. Storage (replace Azure Blob)
- Keep the interface in `src/lib/storage/blob.ts` (upload, signed read URL, delete) but reimplement on
  Supabase Storage buckets. Create buckets (e.g. `public-assets` public; `user-files`, `payslips`,
  `sermons` private). Private buckets get storage RLS policies keyed on `auth.uid()`/path prefix.
  Signed URLs stay short-lived, HTTPS-only, single-object (match the current blob.ts contract).
- Migrate existing blobs Azure -> Supabase as a one-time data step during cutover.

### 5. PHI (unchanged)
- Envelope encryption stays exactly as-is (see [[phi-encryption-keys]], [[phi-crypto-lazy-init]]).
  Supabase is only the host. Ciphertext migrates verbatim; keys do not change. RLS + Supabase at-rest
  encryption are additional layers, not a replacement for the app-layer sealing.

## Cutover runbook (staged, reversible until the final DNS/env flip)
1. Provision Supabase project (US-East). Collect: project URL, publishable (anon) key, `service_role`
   key, JWT secret, pooled + direct connection strings. Owner puts them in `.env` (server secrets are
   NOT `NEXT_PUBLIC_`; never commit). `.env.example` documents the names only.
2. `prisma migrate deploy` against Supabase direct URL; enable pgvector; verify schema parity + no drift.
3. Data migration: `pg_dump` current DB -> restore into Supabase (PHI ciphertext preserved). Verify row
   counts + a PHI decrypt smoke test.
4. Provision Supabase identities for existing users (id == User.id) via a backfill script.
5. Apply the auth.uid()-based RLS migration (Phase-1 rework + system-wide policies).
6. Wire the Supabase JWT minting into the post-passkey session; set `request.jwt.claims` in `withRls`;
   swap `blob.ts` to Supabase Storage; migrate blobs.
7. Verify (below), then flip `DATABASE_URL`/`DIRECT_URL`/storage env in the Contabo US-East deploy.

## Verification (must pass before cutover)
- Passkey login still works end to end; a logged-in user reads/writes their own data.
- RLS isolation as the `authenticated` role with `request.jwt.claims.sub = A`: user B's rows invisible/
  rejected across ALL tables; staff/coach branches match app rules; public pages still render published
  content; unset claims see nothing. Extend the Slice-7 integration tests to the full table set.
- Storage upload/download via signed URL; private bucket denies cross-user access.
- `npx tsc --noEmit` no new errors; `npm run build` succeeds (isolated NEXT_DIST_DIR); suite green.
- pgvector search still works on Supabase.

## Env vars (server secrets NOT NEXT_PUBLIC_; never commit)
- Public: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
- Secret: `DATABASE_URL` (pooled), `DIRECT_URL` (direct), `SUPABASE_SERVICE_ROLE_KEY`,
  `SUPABASE_JWT_SECRET`, `SUPABASE_STORAGE_BUCKET`(s), plus a runtime DB role that is subject to RLS.

## Sign-off decisions (owner)
- O1 (recommended: YES): rework RLS to Supabase-native `auth.uid()` (via `request.jwt.claims` set in
  `withRls`), rather than keeping `current_setting('app.user_id')`. Aligns with "Supabase applies RLS".
- O2: Supabase user id == our `User.id` (recommended, simplest for `auth.uid()`), vs a `supabase_uid`
  mapping column on User.
- O3: confirm US-East Supabase region (e.g. `us-east-1`) to sit near the Contabo US-East app.
- O4: Storage bucket layout + whether payslips/sermons stay private with per-user path policies.
- O5: data-migration window (accept brief write downtime during pg_dump/restore) vs a live logical-
  replication cutover (more complex).

## Dependencies / ordering
- Supersedes the standalone Slice-7 RLS approach: Slice 7 (Phase 1) is REBASED onto auth.uid() as part
  of this, and RLS is completed system-wide here. Do not implement Slice-7 Phase 2 separately.
- Independent of the feature slices' code; but every new slice table needs an RLS policy added here.
