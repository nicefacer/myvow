# Assignable admin pages: an admin can hand one /admin page to one named person

## What this does

`/admin` gated the whole tree on ADMIN and SUPER_ADMIN. That is why the ChatRestore
case queue had been moved out to `/staff/dashboard/reviews`, and why four links in
the staff sidebar pointed into `/admin` and landed every staff member on
`/unauthorized`.

This changes the gate rather than the addresses. `/admin` keeps its ADMIN floor for
every page except a named registry. For those, the question becomes whether an
administrator put this person's name on it — and a granted staff member or
ambassador opens the page at its real address **inside their own portal chrome**,
without being promoted.

- **Design:** `docs/superpowers/specs/2026-10-26-assignable-admin-pages-design.md`
- **Plan:** `docs/superpowers/plans/2026-10-26-assignable-admin-pages.md`

## How it decides

Five enforcement points, all resolving through one registry plus one grant read —
there is no second copy of the rule:

| Layer | What it does |
|---|---|
| `src/middleware.ts` | Outer filter. Admits a `wired` page's portal roles; keeps the ADMIN floor everywhere else. Uses set membership, not the numeric `ROLE_HIERARCHY` — without that, every COACH (level 3, same as VOLUNTEER) would have walked into the both-portals pages. |
| `src/lib/admin-pages/access.ts` | Authoritative. Requires `status === 'ACTIVE'`, reads the **stored** role (never the session token), enforces the page's `portals`, requires `grantEnforced`, then the grant. Deliberately uncached, so a revocation bites on the next page load. |
| `src/app/admin/layout.tsx` | Chooses a shell: admins get the admin sidebar, a granted staff member or ambassador gets their own portal chrome. |
| Per-page `layout.tsx` | The three round-one pages are client components, so their guard lives in a sibling server layout. |
| API handlers | Each gains a grant branch **beside** its admin check, never a widened role. |

Grants are rows in `admin_page_grants`; every grant and revocation also writes an
append-only `admin_page_grant_events` row in the same transaction, with a trigger
rejecting UPDATE and DELETE. Revocation deletes the grant row, so that event table
is the only trace it happened — which is why it is append-only rather than an
`AuditLog` write that swallows its own errors.

## Two pages were withheld after review

- **`/admin/payroll` is not scoped to the requester.** `GET /api/payroll` with no
  parameters returns every employee's record, and the page also reads ADMIN-only
  `/api/staff`, which lists every salary. "My Payroll" in the staff sidebar and
  "Payroll" in the admin sidebar are different pages. It is `wired: false`, stays
  ADMIN-only, and a test asserts a stale payroll grant row opens nothing.
- **`/admin/reports` handed a grantee platform revenue** under a programme label —
  subscription revenue, shop revenue, twelve months of monthly figures and the last
  ten payments, while the design's never-assignable list names `revenue`. A grantee
  now receives `users` and `volunteers` only, server-side: the revenue queries are
  not run for them. Admins keep the full payload.

## Bugs fixed on the way through

- **`/api/beneficiaries` had no role check at all** — `if (!session)` and nothing
  else, so any signed-in member could read and create beneficiaries. Both verbs now
  gate on the grant.
- **`/admin/volunteers` rendered an empty list.** `/api/users` filtered on
  `where.isAmbassador` and `where.isCoach`, columns that do not exist on `User`.
  Prisma rejected the query and the page swallowed it with `.catch(() => {})`. Now
  filters on the `role` enum.
- **The six dead staff links and tiles** (beneficiaries, events, programs, payroll,
  and two overview tiles) are gone from the sidebar and rebuilt from grants.

## Staged on purpose

The case queue still uses its `STAFF_ROLES` role gate. It is `wired: true` so
middleware admits staff, and `grantEnforced: false` so nothing downstream pretends
a grant decides it. Flipping it is a **separate change that ships only after an
admin has assigned the queue** — it has 60-minute SLAs, and flipping both at once
would take a clinical queue dark.

Because of that, the assignment panel deliberately does not offer a Case Reviews
checkbox: a control that reports success while removing no access is worse than no
control. Pre-assignment before the flip is done through
`PUT /api/admin/page-grants`, which still accepts the queue by design.

Round two — the pages that currently admit STAFF by role — moves one page at a
time, each with its own list of who must be granted before the switch.

## Deploy sequence

1. **The migration must ship before or with this code.** `grantedNavFor` is awaited
   unguarded in both portal layouts, so without `admin_page_grants` every staff and
   ambassador page 500s over an optional nav section.
2. Assign the pages their holders should have.
3. Only then, the separate change that flips the queue to grant-only.

## Testing

441/444 suites, 5,848/5,867 tests. The three failures are pre-existing and
unrelated: `postgres-rls-phase1` requires `RUNTIME_DB_PASSWORD` (and throws by
design rather than passing as superuser), `coach-offers-routes` needs Stripe keys,
and `sermon-scripture` passes in isolation. A production `next build` passes clean.

## Known follow-ups, not in this PR

- `/api/reports` decides admin-ness from the session token, not the database, so a
  demoted admin keeps the revenue payload until re-login. Harmless before; this PR
  hangs money on it.
- A "Programme Reports" grantee currently sees two numbers — the overview never
  carried programme counts.
- `src/components/ui/data-table.tsx` calls `col.cell({ row: { original } })` while
  every custom cell across eight admin pages reads the field directly and gets
  `undefined` — including the Ban, Suspend, Reset-password and Delete buttons on
  `/admin/staff`. Pre-existing. The two columns this PR adds are the only correct
  call sites in the tree.

  > **⚠️ Merge-order hazard.** Branch `claude/sweet-pike-4c6f96` (commit `cd2375c`)
  > fixes that contract by changing `cell?: (data: { row: { original: T } })` to
  > `cell?: (row: T)`. It was cut from `main` and does not contain this PR. Both
  > branches are correct in isolation; merged together, the two columns this PR
  > adds (`d.row.original.id` at `src/app/admin/staff/page.tsx:90` and
  > `src/app/admin/volunteers/page.tsx:90`) throw. Under the new contract `d` is
  > the row, so `d.row` is `undefined` and reading `.original` raises
  > `TypeError: Cannot read properties of undefined (reading 'original')` during
  > render, taking the row down. **The symptom is a broken staff list, not a
  > silently wrong panel** — loud and immediate, which is the better of the two
  > failure modes, but do not go looking for subtly-wrong data.
  >
  > **CI will still not catch it.** Those cells are typed `(d: any)`, so
  > TypeScript stays quiet, and the new contract test covers `data-table.tsx`
  > rather than the pages.
  >
  > Whichever branch merges second must change `d.row.original.id` → `d.id` in
  > those two files. Nothing else in this PR is affected.
  >
  > **Bundle this with it, same two files:** both pages do
  > `users.filter(u => !u.deletedAt)` at line 115, but `/api/users` selects only
  > `{ id, role, avatar, emailVerified, isStaff, createdAt }`. `deletedAt` never
  > arrives, so the filter always passes and soft-deleted staff and ambassadors
  > are listed. (`User` does have the column; it simply is not fetched.) It fails
  > closed — the grants API refuses a non-ACTIVE target and the guard requires
  > `status === 'ACTIVE'` — so it is a listing bug, not an access one.
- The append-only triggers on `case_access_events`, `review_claim_events` and the new
  `admin_page_grant_events` are `BEFORE UPDATE OR DELETE ... FOR EACH ROW`, which does
  not fire on `TRUNCATE`. Inherited; wants one change covering all three.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
