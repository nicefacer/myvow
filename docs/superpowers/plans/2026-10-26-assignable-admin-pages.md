# Assignable Admin Pages Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let an admin grant an individual `/admin` page to an individual staff member or ambassador, who then opens it at its real address inside their own portal chrome.

**Architecture:** A code-defined registry names which `/admin` pages are assignable. Middleware stops refusing STAFF and VOLUNTEER on registry paths and defers to a server-side guard that reads an `AdminPageGrant` row; every other `/admin` path keeps today's ADMIN floor untouched. The admin layout splits into a server layout that resolves the viewer and the existing client chrome, so a granted non-admin is rendered inside their own `PortalShell` instead.

**Tech Stack:** Next.js 15 App Router, Prisma 5, PostgreSQL (Docker `myvow-pg`, localhost:5433), Zod 3, Jest 29 (`maxWorkers: 1`, serial), next-auth JWT.

**Spec:** `docs/superpowers/specs/2026-10-26-assignable-admin-pages-design.md`

## Scope

This plan covers the mechanism and **round one only** — the case queue plus the six pages and tiles that are dead today. Round two (moving pages that currently admit STAFF by role) is a separate plan, for the reason the spec gives: each of those is an access removal needing its own grant list before the switch.

## Global Constraints

- Migrations come from `npm run db:new-migration` or `prisma migrate diff`. **Never** `prisma db push` — `npm run db:push` is a script that refuses.
- Shadow database for migrate-diff: `postgresql://postgres:postgres@localhost:5433/myvow_shadow`. Strip any pgvector `DROP INDEX` from generated SQL.
- Every new Prisma model must be added to `MODEL_CLASSIFICATION` in `src/lib/residency/classification.ts` or a test fails. A row naming or belonging to an identifiable person is `REGIONAL`.
- `npm run db:check` must report no drift before each commit that touches the schema.
- Integration tests: `@jest-environment node`, repoint `DATABASE_URL` to `myvow_test` before importing `@/lib/prisma`, `export {}` at the end. Run with `--runInBand --testPathIgnorePatterns '\.claude/'`. `npm run test:db:reset` before a full suite.
- Tests live flat in `__tests__/`, named `<topic>.test.ts` or `<topic>.integration.test.ts`.
- `npm run lint` runs with `--max-warnings 0`. `npm run typecheck` must pass.
- The gate keys on the `role` enum, never on `User.isStaff`.
- `SUPERVISOR_ROLES` (ADMIN, SUPER_ADMIN) is unchanged throughout. A grant never confers it.

## Review Focus

Five failure modes the spec implies that no task's happy path exercises. Each has a test pinned to the task that owns the code.

1. **A MEMBER with `isStaff = true` is grantable from `/admin/staff` and then bounced by middleware.** The grant API must refuse a role that cannot reach `/admin` at all. — Task 7.
2. **A revoked grant must die on the next page load, not the next sign-in.** The guard must not be cached by Next's data cache or React `cache()` across requests. — Task 4.
3. **`ROLE_HIERARCHY` is numeric and VOLUNTEER is 3, STAFF is 4.** The existing middleware check passes anyone at or above the lowest required level, so a registry entry granted only to ambassadors must not become reachable by every STAFF. — Task 5.
4. **Registry paths must match on a path segment, not a bare string prefix.** `/admin/eventsomething` must not inherit `/admin/events`' audience — the same bug `isStaffApi` already guards against. — Task 5.
5. **`/api/reports` and `/api/payroll` are shared endpoints, not admin-page-private.** Adding a grant branch must not widen them to any signed-in member. — Task 12.

---

### Task 1: The registry

**Files:**
- Create: `src/lib/admin-pages/registry.ts`
- Test: `__tests__/admin-page-registry.test.ts`

**Interfaces:**
- Produces:
  - `type AdminPagePortal = 'STAFF' | 'VOLUNTEER'`
  - `type AdminPageKey = string` (branded by the const array)
  - `interface AdminPage { key: string; href: string; label: string; description: string; icon: string; dataPaths: readonly string[]; portals: readonly AdminPagePortal[]; wired: boolean }`
  - `export const ADMIN_PAGES: readonly AdminPage[]`
  - `export function adminPageByKey(key: string): AdminPage | undefined`
  - `export function adminPageForPath(pathname: string): AdminPage | undefined`
  - `export function adminPageForDataPath(pathname: string): AdminPage | undefined`

`icon` is a lucide-react export name as a string, not a component — these values cross the server/client boundary in Task 10 and a component reference is not serializable.

`wired: true` means the page's guard is live. Round one: `chatrestore-cases`, `beneficiaries`, `events`, `reports`, `payroll`. Everything else in the spec's round-two list is present with `wired: false`.

- [ ] **Step 1: Write the failing test**

```ts
describe('adminPageForPath', () => {
  it('matches a registry page at its exact path', () => {
    expect(adminPageForPath('/admin/chatrestore-cases')?.key).toBe('chatrestore-cases')
  })
  it('matches a sub-path of a registry page', () => {
    expect(adminPageForPath('/admin/course-reviews/abc')?.key).toBe('course-reviews')
  })
  it('does not match a path that merely starts with the same string', () => {
    expect(adminPageForPath('/admin/eventsomething')).toBeUndefined()
  })
  it('does not match a page outside the registry', () => {
    expect(adminPageForPath('/admin/users')).toBeUndefined()
  })
})

describe('ADMIN_PAGES', () => {
  it('never lists a money, identity or access-control surface', () => {
    const forbidden = ['users', 'staff', 'settings', 'audit-log', 'access-grants',
      'payouts', 'wallets', 'shop-fee', 'boost-pricing', 'chatrestore-revenue',
      'mission-critical', 'disputes', 'platform-fee']
    expect(ADMIN_PAGES.filter((p) => forbidden.includes(p.key))).toEqual([])
  })
  it('gives every page a unique key and a unique href', () => {
    expect(new Set(ADMIN_PAGES.map((p) => p.key)).size).toBe(ADMIN_PAGES.length)
    expect(new Set(ADMIN_PAGES.map((p) => p.href)).size).toBe(ADMIN_PAGES.length)
  })
  it('wires exactly the round-one pages', () => {
    expect(ADMIN_PAGES.filter((p) => p.wired).map((p) => p.key).sort())
      .toEqual(['beneficiaries', 'chatrestore-cases', 'events', 'payroll', 'reports'])
  })
  it('never labels a page the same as a row the portal sidebars already carry', () => {
    const taken = ['Overview', 'ChatRestore', 'Journal', 'Community', 'Groups',
      'Prayer Circles', 'Friends', 'My Shop', 'Earnings', 'Blog', 'Events',
      'Programs', 'Referrals', 'Blog Drafts', 'Host Events', 'Testimonials',
      'Support', 'Group Oversight']
    expect(ADMIN_PAGES.filter((p) => taken.includes(p.label))).toEqual([])
  })
})
```

The last case is the spec's "no second copy of anything" anti-goal made mechanical. `/admin/events` is in round one and both portal sidebars already carry an **Events** row pointing somewhere else, so its registry label must say which one it is — "All Events" rather than "Events". Same for `reports` ("Programme Reports", not "Programs") and `payroll`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest __tests__/admin-page-registry.test.ts`
Expected: FAIL — cannot resolve `@/lib/admin-pages/registry`

- [ ] **Step 3: Implement the registry in `src/lib/admin-pages/registry.ts`**

Path matching is exact-or-followed-by-`/`, the same shape as `isStaffApi` in `src/middleware.ts`. The forbidden-key test is the spec's "never assignable" list made mechanical; add a comment saying so, since its value is that adding one of those becomes a test failure rather than a one-line edit.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest __tests__/admin-page-registry.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/lib/admin-pages/registry.ts __tests__/admin-page-registry.test.ts
git commit -m "feat(admin-pages): name which admin pages an admin may hand out"
```

---

### Task 2: Schema and migration

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/<timestamp>_admin_page_grants/migration.sql`
- Modify: `src/lib/residency/classification.ts`
- Test: `__tests__/admin-page-grants-schema.integration.test.ts`

**Interfaces:**
- Produces: Prisma models `AdminPageGrant` and `AdminPageGrantEvent`.

```prisma
model AdminPageGrant {
  id          String   @id @default(uuid()) @db.Uuid
  userId      String
  user        User     @relation("AdminPageGrantHolder", fields: [userId], references: [id], onDelete: Cascade)
  pageKey     String   @db.VarChar(64)
  grantedById String
  grantedBy   User     @relation("AdminPageGrantIssuer", fields: [grantedById], references: [id], onDelete: Restrict)
  createdAt   DateTime @default(now()) @db.Timestamptz(6)

  @@unique([userId, pageKey])
  @@index([pageKey])
  @@map("admin_page_grants")
}

model AdminPageGrantEvent {
  id        String              @id @default(uuid()) @db.Uuid
  action    AdminPageGrantAction
  userId    String
  user      User                @relation("AdminPageGrantSubject", fields: [userId], references: [id], onDelete: Restrict)
  pageKey   String              @db.VarChar(64)
  actorId   String
  actor     User                @relation("AdminPageGrantActor", fields: [actorId], references: [id], onDelete: Restrict)
  createdAt DateTime            @default(now()) @db.Timestamptz(6)

  @@index([userId, createdAt])
  @@index([pageKey, createdAt])
  @@map("admin_page_grant_events")
}

enum AdminPageGrantAction {
  GRANTED
  REVOKED
}
```

`onDelete: Restrict` on both event actors, for the reason `CaseAccessEvent` gives: an audit row whose actor has been deleted accounts for nobody. Four back-relations go on `User`.

Both models are `REGIONAL` in `MODEL_CLASSIFICATION` — a grant row names an identifiable person.

- [ ] **Step 1: Write the failing test**

```ts
// @jest-environment node — repoint DATABASE_URL to myvow_test before importing prisma
it('rejects an UPDATE on admin_page_grant_events', async () => {
  await expect(
    prisma.$executeRawUnsafe(`UPDATE admin_page_grant_events SET page_key = 'x'`)
  ).rejects.toThrow(/append-only/)
})
it('rejects a DELETE on admin_page_grant_events', async () => {
  await expect(
    prisma.$executeRawUnsafe(`DELETE FROM admin_page_grant_events`)
  ).rejects.toThrow(/append-only/)
})
it('refuses two grants of the same page to the same user', async () => { /* expect P2002 */ })
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest __tests__/admin-page-grants-schema.integration.test.ts --runInBand`
Expected: FAIL — relation `admin_page_grant_events` does not exist

- [ ] **Step 3: Edit the schema, generate the migration, add the trigger**

Generate with `npm run db:new-migration`, then append the append-only trigger, copying the shape in `prisma/migrations/20260916200000_review_claim_events/migration.sql`:

```sql
CREATE OR REPLACE FUNCTION reject_admin_page_grant_event_mutation() RETURNS TRIGGER AS $fn$
BEGIN
  RAISE EXCEPTION 'admin_page_grant_events is append-only (attempted %)', TG_OP;
END;
$fn$ LANGUAGE plpgsql;

CREATE TRIGGER admin_page_grant_events_immutable
  BEFORE UPDATE OR DELETE ON "admin_page_grant_events"
  FOR EACH ROW EXECUTE FUNCTION reject_admin_page_grant_event_mutation();
```

Apply to `myvow_test` and the dev database, classify both models, then `npm run db:check`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest __tests__/admin-page-grants-schema.integration.test.ts --runInBand`
Expected: PASS. `npm run db:check` reports no drift.

- [ ] **Step 5: Commit**

```bash
git add prisma/schema.prisma prisma/migrations src/lib/residency/classification.ts __tests__/admin-page-grants-schema.integration.test.ts
git commit -m "feat(admin-pages): store grants with an append-only record of every change"
```

---

### Task 3: Grants data layer

**Files:**
- Create: `src/lib/admin-pages/grants.ts`
- Test: `__tests__/admin-page-grants.integration.test.ts`

**Interfaces:**
- Consumes: `ADMIN_PAGES`, `adminPageByKey` (Task 1); the models from Task 2.
- Produces:
  - `export async function grantedPageKeys(userId: string): Promise<string[]>`
  - `export async function setGrantedPages(input: { userId: string; pageKeys: string[]; actorId: string }): Promise<{ granted: string[]; revoked: string[] }>`

`setGrantedPages` diffs against what is stored, then in **one transaction** creates the added rows, deletes the removed ones, and writes an `AdminPageGrantEvent` per change. Unknown page keys are rejected before the transaction opens.

- [ ] **Step 1: Write the failing test**

```ts
it('writes a GRANTED event in the same transaction as the grant', async () => {
  const r = await setGrantedPages({ userId: staff.id, pageKeys: ['chatrestore-cases'], actorId: admin.id })
  expect(r.granted).toEqual(['chatrestore-cases'])
  expect(await grantedPageKeys(staff.id)).toEqual(['chatrestore-cases'])
  const events = await prisma.adminPageGrantEvent.findMany({ where: { userId: staff.id } })
  expect(events).toHaveLength(1)
  expect(events[0]).toMatchObject({ action: 'GRANTED', pageKey: 'chatrestore-cases', actorId: admin.id })
})

it('leaves a REVOKED event behind when a grant is taken away', async () => {
  await setGrantedPages({ userId: staff.id, pageKeys: ['chatrestore-cases'], actorId: admin.id })
  const r = await setGrantedPages({ userId: staff.id, pageKeys: [], actorId: admin.id })
  expect(r.revoked).toEqual(['chatrestore-cases'])
  expect(await grantedPageKeys(staff.id)).toEqual([])
  expect(await prisma.adminPageGrantEvent.count({ where: { userId: staff.id, action: 'REVOKED' } })).toBe(1)
})

it('writes nothing when the set is unchanged', async () => { /* event count stays 1 */ })
it('refuses a page key that is not in the registry', async () => {
  await expect(setGrantedPages({ userId: staff.id, pageKeys: ['users'], actorId: admin.id }))
    .rejects.toThrow(/not assignable/i)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest __tests__/admin-page-grants.integration.test.ts --runInBand`
Expected: FAIL — cannot resolve `@/lib/admin-pages/grants`

- [ ] **Step 3: Implement both functions in `src/lib/admin-pages/grants.ts`**

Use `prisma.$transaction` with an array of operations, not an interactive callback, so the event rows cannot be committed without their grant.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest __tests__/admin-page-grants.integration.test.ts --runInBand`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/lib/admin-pages/grants.ts __tests__/admin-page-grants.integration.test.ts
git commit -m "feat(admin-pages): read and change a person's grants in one transaction"
```

---

### Task 4: The access guards

**Files:**
- Create: `src/lib/admin-pages/access.ts`
- Test: `__tests__/admin-page-access.integration.test.ts`

**Interfaces:**
- Consumes: `grantedPageKeys` (Task 3), `requireUser` from `src/lib/session.ts`.
- Produces:
  - `export async function canOpenAdminPage(user: { id: string; role: string }, pageKey: string): Promise<boolean>`
  - `export async function requireAdminPage(pageKey: string)` — server components; returns the same shape `requireUser` in `src/lib/session.ts` returns (`{ id, role, avatar, email, firstName, lastName }`), or redirects to `/unauthorized`
  - `export async function adminPageActorFrom(session: unknown, pageKey: string): Promise<string | null>` — API handlers; returns the user id or null

`canOpenAdminPage` returns true for ADMIN and SUPER_ADMIN without a query, then checks for a grant. **Nothing in this module may be wrapped in React `cache()` or `unstable_cache`** — Review Focus 2: a cached answer would outlive a revocation. Add a comment saying so, because it reads like an obvious optimisation.

- [ ] **Step 1: Write the failing test**

```ts
it('lets an admin open a page nobody granted them', async () => {
  expect(await canOpenAdminPage({ id: admin.id, role: 'ADMIN' }, 'chatrestore-cases')).toBe(true)
})
it('refuses a staff member with no grant', async () => {
  expect(await canOpenAdminPage({ id: staff.id, role: 'STAFF' }, 'chatrestore-cases')).toBe(false)
})
it('lets a granted staff member in', async () => {
  await setGrantedPages({ userId: staff.id, pageKeys: ['chatrestore-cases'], actorId: admin.id })
  expect(await canOpenAdminPage({ id: staff.id, role: 'STAFF' }, 'chatrestore-cases')).toBe(true)
})
it('refuses again as soon as the grant is revoked', async () => {
  await setGrantedPages({ userId: staff.id, pageKeys: ['chatrestore-cases'], actorId: admin.id })
  await setGrantedPages({ userId: staff.id, pageKeys: [], actorId: admin.id })
  expect(await canOpenAdminPage({ id: staff.id, role: 'STAFF' }, 'chatrestore-cases')).toBe(false)
})
it('does not let a grant on one page open another', async () => {
  await setGrantedPages({ userId: staff.id, pageKeys: ['events'], actorId: admin.id })
  expect(await canOpenAdminPage({ id: staff.id, role: 'STAFF' }, 'chatrestore-cases')).toBe(false)
})
it('refuses a MEMBER even with a grant row', async () => {
  await setGrantedPages({ userId: member.id, pageKeys: ['events'], actorId: admin.id })
  expect(await canOpenAdminPage({ id: member.id, role: 'MEMBER' }, 'events')).toBe(false)
})
```

The last case matters: middleware admits only STAFF and VOLUNTEER to registry paths, so a MEMBER grant row must never be sufficient on its own either.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest __tests__/admin-page-access.integration.test.ts --runInBand`
Expected: FAIL — cannot resolve `@/lib/admin-pages/access`

- [ ] **Step 3: Implement the three functions in `src/lib/admin-pages/access.ts`**

`requireAdminPage` calls `requireUser('/auth/s/login')` then `canOpenAdminPage`, redirecting to `/unauthorized` on false — matching what `src/app/staff/dashboard/reviews/page.tsx` does today for a non-staff caller. `adminPageActorFrom` returns null rather than throwing, so handlers keep their existing 401 shape.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest __tests__/admin-page-access.integration.test.ts --runInBand`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/lib/admin-pages/access.ts __tests__/admin-page-access.integration.test.ts
git commit -m "feat(admin-pages): decide access from the grant, not from the role"
```

---

### Task 5: Middleware defers on registry paths

**Files:**
- Modify: `src/middleware.ts`
- Test: `__tests__/admin-page-middleware.test.ts`

**Interfaces:**
- Consumes: `adminPageForPath`, `adminPageForDataPath` (Task 1).

Middleware gains one rule: if the request's `routePath` resolves to a registry page, the required roles become that page's `portals` plus ADMIN and SUPER_ADMIN. Same for a request under one of its `dataPaths`. `STAFF_API_PREFIXES` is replaced by the registry's `dataPaths` for `chatrestore-cases` (`/api/admin/reviews`, `/api/admin/escalations`).

**The numeric `ROLE_HIERARCHY` comparison must be bypassed for registry paths** (Review Focus 3). Today the check is `!requiredRoles.includes(userRole) && userLevel < requiredLevel`, so a page whose portals are `['VOLUNTEER']` would admit every STAFF through the level comparison. Registry paths use membership only.

- [ ] **Step 1: Write the failing test**

Follow the mocking shape in `__tests__/review-api-access.test.ts` — `jest.mock('next-auth/jwt')`, a `signedInAs(role)` helper, `passedThrough(res)` reading `x-middleware-next`.

```ts
it('lets STAFF through to a registry page', async () => {
  signedInAs('STAFF')
  expect(passedThrough(await get('/admin/chatrestore-cases'))).toBe(true)
})
it('lets VOLUNTEER through to a page their portal is listed on', async () => { /* passedThrough */ })
it('still refuses STAFF on a non-registry admin page', async () => {
  signedInAs('STAFF')
  expect((await get('/admin/users')).headers.get('location')).toContain('/unauthorized')
})
it('refuses STAFF on a registry page listed for ambassadors only', async () => {
  // guards against the ROLE_HIERARCHY level comparison admitting STAFF at 4 > VOLUNTEER at 3
})
it('does not treat a lookalike path as a registry page', async () => {
  signedInAs('STAFF')
  expect((await get('/admin/eventsomething')).headers.get('location')).toContain('/unauthorized')
})
it('refuses MEMBER on every registry page', async () => { /* redirect to /unauthorized */ })
it('answers 403 JSON, not a redirect, on a registry data path', async () => {
  signedInAs('MEMBER')
  expect((await get('/api/admin/reviews')).status).toBe(403)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest __tests__/admin-page-middleware.test.ts`
Expected: FAIL — STAFF redirected to `/unauthorized` on `/admin/chatrestore-cases`

- [ ] **Step 3: Add the registry branch to `routeRequest` in `src/middleware.ts`**

It goes where `requiredRoles` is computed. Keep the existing comment block explaining `STAFF_API_PREFIXES` but rewrite it to say the registry now owns that list — the comment is the record of why the exception exists and must not be lost.

- [ ] **Step 4: Run both middleware suites**

Run: `npx jest __tests__/admin-page-middleware.test.ts __tests__/review-api-access.test.ts`
Expected: PASS — the existing review-API suite must still pass unchanged.

- [ ] **Step 5: Commit**

```bash
git add src/middleware.ts __tests__/admin-page-middleware.test.ts
git commit -m "feat(admin-pages): middleware hands registry paths to the grant guard"
```

---

### Task 6: Fix the ambassador and coach user lists

**Files:**
- Modify: `src/app/api/users/route.ts:27-29`
- Test: `__tests__/users-role-filters.integration.test.ts`

`where.isAmbassador` and `where.isCoach` reference columns that do not exist on `User`; Prisma rejects the query and `/admin/volunteers` swallows it with `.catch(() => {})`, rendering an empty list. Filter on the `role` enum instead, which is also what the gate keys on.

- [ ] **Step 1: Write the failing test**

```ts
it('returns ambassadors when asked for them', async () => {
  const res = await GET(new NextRequest('http://localhost/api/users?isAmbassador=true'))
  expect(res.status).toBe(200)
  const ids = (await res.json()).users.map((u) => u.id)
  expect(ids).toContain(volunteer.id)
  expect(ids).not.toContain(staff.id)
})
it('returns coaches when asked for them', async () => { /* role COACH only */ })
it('still returns staff by the isStaff flag', async () => { /* unchanged behaviour */ })
```

`isStaff` keeps its existing flag-based behaviour: it is a real column and changing it is out of scope.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest __tests__/users-role-filters.integration.test.ts --runInBand`
Expected: FAIL — Prisma rejects `Unknown argument isAmbassador`

- [ ] **Step 3: Replace the two filters in `src/app/api/users/route.ts`**

`isAmbassador === 'true'` → `where.role = 'VOLUNTEER'`; `isCoach === 'true'` → `where.role = 'COACH'`. Note in a comment that these were columns that never existed and the page's own `.catch` hid it.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest __tests__/users-role-filters.integration.test.ts --runInBand`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/app/api/users/route.ts __tests__/users-role-filters.integration.test.ts
git commit -m "fix(admin): the volunteers list queries a column that exists"
```

---

### Task 7: The grants API

**Files:**
- Create: `src/app/api/admin/page-grants/route.ts`
- Test: `__tests__/admin-page-grants-route.test.ts`

**Interfaces:**
- Consumes: `setGrantedPages`, `grantedPageKeys` (Task 3); `ADMIN_PAGES` (Task 1).
- Produces: `GET /api/admin/page-grants?userId=` → `{ pages: AdminPage[]; granted: string[] }`; `PUT` with body `{ userId: string, pageKeys: string[] }` → `{ granted: string[]; revoked: string[] }`.

ADMIN and SUPER_ADMIN only — this route hands out access, so it is never itself assignable. Zod-validate the body.

**Review Focus 1 lives here:** the subject's role must be one the page's `portals` lists. A `User` with `isStaff = true` and `role = MEMBER` is grantable from `/admin/staff` and would be refused by middleware forever, so the API refuses the grant with a message the panel can show.

- [ ] **Step 1: Write the failing test**

```ts
it('refuses a caller who is not an admin', async () => { /* 401, STAFF session */ })
it('grants a page to a staff member', async () => { /* 200, granted: ['chatrestore-cases'] */ })
it('refuses a page that is not in the registry', async () => { /* 400 */ })
it('refuses to grant a staff-only page to an ambassador', async () => { /* 400 */ })
it('refuses to grant to a MEMBER who merely has isStaff set', async () => {
  // 400, body names the role problem rather than failing silently
})
it('refuses a malformed body', async () => { /* 400, pageKeys not an array */ })
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest __tests__/admin-page-grants-route.test.ts`
Expected: FAIL — route module not found

- [ ] **Step 3: Implement `GET` and `PUT` in `src/app/api/admin/page-grants/route.ts`**

Follow the error shape the existing admin routes use (`{ error }` with 400/401), since the panel reads `payload?.error`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest __tests__/admin-page-grants-route.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/app/api/admin/page-grants/route.ts __tests__/admin-page-grants-route.test.ts
git commit -m "feat(admin-pages): an admin can grant and revoke pages over the API"
```

---

### Task 8: The assignment panel

**Files:**
- Create: `src/components/admin/AssignedPages.tsx`
- Modify: `src/app/admin/staff/page.tsx`
- Modify: `src/app/admin/volunteers/page.tsx`
- Test: `__tests__/assigned-pages-panel.test.tsx`

**Interfaces:**
- Consumes: the Task 7 endpoints.
- Produces: `export function AssignedPages({ userId, portal }: { userId: string; portal: 'STAFF' | 'VOLUNTEER' })` — renders the current grants as chips and an edit panel of checkboxes.

Both admin lists render a pseudonymous `id` and `RevealMemberIdentity`; `/api/users` returns no names. Per the spec the panel identifies people by **exact email search through the existing blind index** — the search box already on `/admin/staff`. No name is rendered here and nothing is written to the reveal log.

Only pages whose `portals` include `portal` are offered.

- [ ] **Step 1: Write the failing test**

```tsx
it('shows the pages this person already holds', async () => { /* chip per granted page */ })
it('shows "No pages assigned" when they hold none', async () => { /* … */ })
it('offers only the pages this portal may be granted', async () => {
  // a STAFF-only page is absent from an ambassador's panel
})
it('sends the full set of keys on save, not a delta', async () => { /* PUT body assertion */ })
it('shows the error the API returned rather than a generic one', async () => { /* role refusal from Task 7 */ })
it('renders no member name anywhere', async () => { /* … */ })
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest __tests__/assigned-pages-panel.test.tsx`
Expected: FAIL — component not found

- [ ] **Step 3: Implement the component, then add an "Assigned pages" column to both admin pages**

Follow the existing client-page idiom in `src/app/admin/staff/page.tsx`: `useState` + `fetch` + `useToast`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest __tests__/assigned-pages-panel.test.tsx`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/components/admin/AssignedPages.tsx src/app/admin/staff/page.tsx src/app/admin/volunteers/page.tsx __tests__/assigned-pages-panel.test.tsx
git commit -m "feat(admin-pages): assign pages from the staff and ambassador lists"
```

---

### Task 9: Split the admin layout

**Files:**
- Create: `src/components/layout/AdminShell.tsx` (today's client chrome, moved verbatim)
- Modify: `src/app/admin/layout.tsx` (becomes a server component)
- Test: `__tests__/admin-layout-shell.test.tsx`

**Interfaces:**
- Consumes: `requireUser`, `grantedPageKeys` (Task 3), `ADMIN_PAGES` (Task 1).
- Produces: `export function AdminShell({ children }: { children: ReactNode })` — the existing sidebar, `ADMIN_NAV`, collapse state and `NotificationBell`, unchanged.

The server layout resolves the viewer. ADMIN and SUPER_ADMIN get `AdminShell`. A STAFF or VOLUNTEER viewer gets their portal chrome from Task 10 instead, with their granted pages. Anyone else never reaches here — middleware stopped them.

The `leavesAdmin` flag and the `/staff/dashboard/reviews` entry in `ADMIN_NAV` are replaced by a normal `/admin/chatrestore-cases` row in Task 11, not here.

- [ ] **Step 1: Write the failing test**

```tsx
it('gives an admin the admin sidebar', async () => { /* ADMIN_NAV labels present */ })
it('gives a granted staff viewer their own portal chrome', async () => {
  // "Staff" portal pill present; admin-only nav labels absent
})
it('shows a granted staff viewer only the pages they hold', async () => { /* … */ })
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest __tests__/admin-layout-shell.test.tsx`
Expected: FAIL — `AdminShell` not found

- [ ] **Step 3: Move the client chrome into `AdminShell.tsx` and make the layout a server component**

The move is mechanical: everything currently in `src/app/admin/layout.tsx` below the imports becomes `AdminShell`, keeping `'use client'`. The new layout holds no JSX of its own beyond choosing a shell.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest __tests__/admin-layout-shell.test.tsx && npm run typecheck`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/components/layout/AdminShell.tsx src/app/admin/layout.tsx __tests__/admin-layout-shell.test.tsx
git commit -m "refactor(admin): the admin layout chooses a shell for who is looking"
```

---

### Task 10: Granted pages in the portal sidebars

**Files:**
- Create: `src/components/layout/StaffPortalChrome.tsx`
- Create: `src/components/layout/AmbassadorPortalChrome.tsx`
- Create: `src/components/layout/granted-admin-section.tsx`
- Modify: `src/app/staff/dashboard/layout.tsx` (becomes a server component)
- Modify: `src/app/ambassador/dashboard/layout.tsx` (becomes a server component)
- Test: `__tests__/granted-admin-section.test.tsx`

**Interfaces:**
- Consumes: `grantedPageKeys` (Task 3), `ADMIN_PAGES` (Task 1), `PortalShell` and `PortalNavSection` from `src/components/layout/PortalShell.tsx`.
- Produces:
  - `export interface GrantedPageView { key: string; href: string; label: string; icon: string }`
  - `export function grantedAdminSection(pages: GrantedPageView[]): PortalNavSection | null` — in a `'use client'` module, because it resolves `icon` names to lucide components.
  - `StaffPortalChrome` / `AmbassadorPortalChrome`, each taking `{ granted: GrantedPageView[]; children: ReactNode }` and holding that portal's existing `SECTIONS`.

`icon` crosses the boundary as a **string**, not a component — a `LucideIcon` is not serializable from a server component.

The staff layout's four hardcoded `Administration` links come out; the section is built from grants. `grantedAdminSection` returns `null` for an empty list, so a person with no grants sees no section rather than an empty heading. The ambassador chrome gains the section it never had, placed after `Outreach`.

- [ ] **Step 1: Write the failing test**

```tsx
it('returns null when nothing is granted', () => {
  expect(grantedAdminSection([])).toBeNull()
})
it('labels the section Administration', () => { /* … */ })
it('resolves an icon name to a component', () => { /* item.icon is a function */ })
it('keeps the order the registry gives', () => { /* … */ })

it('shows a granted staff member the Administration section', async () => { /* … */ })
it('no longer hardcodes the four admin links', async () => {
  // rendering the staff chrome with granted: [] shows no /admin/* href at all
})
it('adds no row whose label already exists in that sidebar', async () => {
  // granted: [events] must not produce a second row reading "Events"
})
```

The last two assertions are the ones that matter: the first proves the dead links are gone, the second that a granted page cannot land a duplicate label beside the portal's own row.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest __tests__/granted-admin-section.test.tsx`
Expected: FAIL — module not found

- [ ] **Step 3: Implement the helper and both chrome components, then convert both layouts**

Each layout becomes `async`, reads the viewer with `requireUser` and their grants, maps registry entries to `GrantedPageView`, and renders its chrome.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest __tests__/granted-admin-section.test.tsx && npm run typecheck`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/components/layout/StaffPortalChrome.tsx src/components/layout/AmbassadorPortalChrome.tsx src/components/layout/granted-admin-section.tsx src/app/staff/dashboard/layout.tsx src/app/ambassador/dashboard/layout.tsx __tests__/granted-admin-section.test.tsx
git commit -m "feat(admin-pages): granted pages appear in the viewer's own sidebar"
```

---

### Task 11: The case queue returns to /admin

**Files:**
- Modify: `src/app/admin/chatrestore-cases/page.tsx` (redirect → the real queue)
- Modify: `src/app/staff/dashboard/reviews/page.tsx` (queue → redirect)
- Modify: `src/components/layout/AdminShell.tsx` (drop `leavesAdmin`)
- Modify: `src/app/staff/dashboard/page.tsx` (tile href)
- Modify: `src/app/coach/provider-dashboard/page.tsx:346`
- Modify: `src/app/admin/on-demand-pastors/page.tsx:27` (comment)
- Test: `__tests__/staff-review-page.test.tsx` (move/retarget), `__tests__/review-queue-address.test.ts`

The page body moves unchanged, **including its `STAFF_ROLES` gate**. Swapping it for the grant guard is Task 13, after assignments exist — the spec's deploy-day sequence. This task is address-only.

- [ ] **Step 1: Write the failing test**

```ts
it('serves the queue at the admin address', async () => { /* renders the table */ })
it('redirects the old staff address, carrying the status filter', async () => {
  // /staff/dashboard/reviews?status=PENDING → /admin/chatrestore-cases?status=PENDING
})
it('leaves no link anywhere pointing at the old address', () => {
  // grep src for '/staff/dashboard/reviews' outside the redirect file itself
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest __tests__/review-queue-address.test.ts`
Expected: FAIL — the admin address redirects away

- [ ] **Step 3: Swap the two files and retarget every link**

The redirect keeps 307, and keeps the comment explaining why not 308. Carry `?status=` across, as the existing redirect does.

- [ ] **Step 4: Run the review suites**

Run: `npx jest __tests__/review-queue-address.test.ts __tests__/staff-review-page.test.tsx __tests__/review-queue.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/app/admin/chatrestore-cases src/app/staff/dashboard/reviews src/components/layout/AdminShell.tsx src/app/staff/dashboard/page.tsx src/app/coach/provider-dashboard/page.tsx src/app/admin/on-demand-pastors/page.tsx __tests__
git commit -m "feat(reviews): the case queue is served from the admin tree again"
```

---

### Task 12: Wire the four dead pages to the guard

**Files:**
- Modify: `src/app/admin/beneficiaries/page.tsx`, `src/app/admin/events/page.tsx`, `src/app/admin/reports/page.tsx`, `src/app/admin/payroll/page.tsx`
- Modify: `src/app/api/beneficiaries/route.ts`, `src/app/api/events/route.ts`, `src/app/api/reports/route.ts`, `src/app/api/payroll/route.ts`
- Modify: `src/app/staff/dashboard/page.tsx` (the two dead overview tiles)
- Test: `__tests__/round-one-page-access.integration.test.ts`

Each page calls `requireAdminPage(<key>)`. Each handler gains a grant branch **beside** its existing admin check, via `adminPageActorFrom` — not a widened role (Review Focus 5).

- [ ] **Step 0: Settle the payroll scope — a blocker, not a note**

Read `src/app/api/payroll/route.ts` and `src/lib/payroll/payroll-service.ts` and establish whether the data is scoped to the requesting user. The staff sidebar called it "My Payroll" and the admin sidebar calls it "Payroll". **If it returns everyone's records, remove `payroll` from the round-one registry and report it** — granting it would hand a staff member every salary. Do not gate-and-ship an unscoped payroll page.

- [ ] **Step 1: Write the failing test**

```ts
it('refuses a signed-in member on /api/beneficiaries', async () => {
  // 401/403 — today this endpoint checks only that a session exists
})
it('lets a granted staff member read beneficiaries', async () => { /* 200 */ })
it('refuses a staff member with no grant', async () => { /* 401 */ })
it('does not widen /api/reports to a signed-in member', async () => { /* 403 */ })
it('does not widen /api/payroll to a signed-in member', async () => { /* 403 */ })
it('still serves an admin on all four', async () => { /* 200 each */ })
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest __tests__/round-one-page-access.integration.test.ts --runInBand`
Expected: FAIL — `/api/beneficiaries` answers 200 to a plain member

- [ ] **Step 3: Add the page guards and the handler branches**

`/api/beneficiaries` gets the role check it never had, in the same change.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest __tests__/round-one-page-access.integration.test.ts --runInBand`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/app/admin src/app/api src/app/staff/dashboard/page.tsx __tests__/round-one-page-access.integration.test.ts
git commit -m "feat(admin-pages): the four dead staff links open for the people granted them"
```

---

### Task 13: Flip the case queue to grant-only

**Files:**
- Modify: `src/app/admin/chatrestore-cases/page.tsx`
- Modify: `src/lib/reviews/transition-response.ts` (the four queue handlers' gate)
- Modify: `src/lib/admin-pages/registry.ts` (`chatrestore-cases` stays `wired: true`)
- Test: `__tests__/review-grant-gate.integration.test.ts`

**This task ships separately, after an admin has assigned the queue.** The spec's deploy-day section is explicit: the queue has 60-minute SLAs and nobody can work it between this change and the first assignment. Do not fold this into Task 11's deploy.

The page's `STAFF_ROLES.includes(user.role)` check becomes `requireAdminPage('chatrestore-cases')`. `staffUserIdFrom` in `src/lib/reviews/transition-response.ts` becomes grant-aware, so list, claim, complete and reveal all require the grant. `SUPERVISOR_ROLES` and `supervisorUserIdFrom` are untouched — release stays ADMIN and SUPER_ADMIN.

- [ ] **Step 1: Write the failing test**

```ts
it('refuses an ungranted staff member on the queue page', async () => { /* redirect /unauthorized */ })
it('refuses an ungranted staff member on claim', async () => { /* 401 */ })
it('lets a granted staff member claim', async () => { /* 200 */ })
it('still refuses a granted staff member on release', async () => {
  // SUPERVISOR_ROLES unchanged: a grant is not a promotion
})
it('still lets an admin do everything', async () => { /* … */ })
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest __tests__/review-grant-gate.integration.test.ts --runInBand`
Expected: FAIL — an ungranted staff member is still admitted

- [ ] **Step 3: Replace the role gate with the grant gate**

Update the doc comment at the top of `src/app/admin/chatrestore-cases/page.tsx` to describe the grant gate. The existing comment narrates the move to the staff tree and is now the history of a page that moved back; rewrite it rather than delete it, because the reason the blanket role gate was wrong is still the reason this design exists.

- [ ] **Step 4: Run the full review suite**

Run: `npx jest __tests__ --runInBand --testPathIgnorePatterns '\.claude/'`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/app/admin/chatrestore-cases/page.tsx src/lib/reviews/transition-response.ts __tests__/review-grant-gate.integration.test.ts
git commit -m "feat(reviews): the case queue opens for the people an admin assigned"
```

---

## Deploy sequence

Tasks 1–12 ship together. Then, and only then:

1. An admin opens `/admin/staff` and assigns `chatrestore-cases` to the reviewers who should have it.
2. Task 13 ships.

Between step 1 and step 2 the queue still works on the old role gate, so there is no window where a clinical case with an SLA has nobody able to open it. Shipping Task 13 with Tasks 1–12 takes the queue dark.
