# Assignable admin pages

**Date:** 2026-10-26
**Status:** design, awaiting approval

## Intent

An admin should be able to hand a single `/admin` page to a named staff member
or ambassador, and that person should then be able to open it — from their own
dashboard, in their own chrome, without being promoted to ADMIN.

The case queue is the page that prompted this and the one that must work on day
one. ChatRestore members ask for a person to look at their situation; that
request becomes a case; staff claim it, read the brief, and answer it. The
queue is admin furniture — it belongs in the admin tree with the rest of the
operation — but the people who work it are staff, and staff are not admins.

### Why this is not a move

The queue already lived at `/admin/chatrestore-cases` and was moved out to
`/staff/dashboard/reviews` in a recent change. The reason is recorded in
`src/app/admin/chatrestore-cases/page.tsx` and is worth restating, because this
design is only correct if it does not recreate the bug:

`src/middleware.ts` gates the whole `/admin` tree on ADMIN and SUPER_ADMIN.
Every endpoint the queue drives — list, claim, complete, reveal — gates on
`STAFF_ROLES` (STAFF, ADMIN, SUPER_ADMIN) instead. So the page was behind a
door its own endpoints did not require, and a staff member clicking "Cases
awaiting review" on their dashboard landed on `/unauthorized`. Moving the page
was the cheapest fix available at the time.

Moving it back without changing the gate would restore that bug exactly. This
design changes the gate: `/admin` keeps its ADMIN floor for every page except a
named set, and for that set the decision moves from "what role are you" to "did
an admin put your name on this."

### The same bug, already shipped, elsewhere

`src/app/staff/dashboard/layout.tsx` has an **Administration** section with
four hardcoded links into the admin tree: `/admin/beneficiaries`,
`/admin/events`, `/admin/reports`, `/admin/payroll`. A STAFF user clicking any
of them hits the middleware's ADMIN floor and lands on `/unauthorized`. Those
four links are dead today.

`src/app/staff/dashboard/page.tsx` has two more dead `/admin` tiles on the
overview — Beneficiaries and Upcoming events. Same class of mistake, same fix.

## Goals

1. An admin can grant and revoke individual `/admin` pages to individual staff
   members and ambassadors.
2. A granted page appears in that person's own portal sidebar, under
   **Administration**, and opens at its real `/admin/...` address inside their
   own portal chrome — staff chrome for staff, ambassador chrome for
   ambassadors.
3. Someone without a grant gets the same refusal a member gets. For a page in
   the registry, the role alone never opens it — at the page or at its API.
4. A grant is reach, not rank. The person keeps STAFF or VOLUNTEER; nothing
   else about their account changes; revoking touches nothing else either.
5. The case queue returns to `/admin/chatrestore-cases` and is the first
   assignable page.
6. The six dead `Administration` links and tiles start working for the people
   who are granted them, and stop being shown to people who are not.
7. Grants and revocations are recorded durably.

## Non-goals

- Group, team, or department-level assignment. Assignment is per-person.
- Making every admin page assignable. There are 58 `page.tsx` files under
  `src/app/admin`; see *The registry* below for which are in scope and which
  must never be.
- Changing who may release another reviewer's claim. `SUPERVISOR_ROLES`
  (ADMIN, SUPER_ADMIN) is unchanged, and a grant does not confer it.
- Time-boxed or expiring grants. A grant lasts until revoked.
- Self-service requests. Only an admin creates a grant.
- Touching the COACH portal. Staff and ambassadors only.

## Anti-goals

Things that would make this a failure even if it technically worked:

- **A second copy of the case queue.** Two pages rendering the same queue
  differently is how a reviewer and a supervisor come to disagree about what is
  outstanding. There is one queue at one address.
- **A second copy of anything else, either.** Both portal sidebars already
  carry Events, Blog, Community, Prayer Circles entries, and the ambassador
  sidebar has its own Group Oversight. A granted admin page must not land a
  second row with the same label pointing somewhere different.
- **A grant that quietly widens data access.** Each assignable page must be
  reviewed for what it exposes before it joins the registry. This codebase
  encrypts PHI, pseudonymises the clinical queue, and writes an append-only row
  before revealing a member's name. A page-level grant must not become a
  side-door around any of that.
- **A gate that lives in exactly one place.** The reason the original bug was
  possible is that the entire gate on a pseudonymous clinical queue was a
  prefix table in middleware. Middleware remains the outer filter; the
  authoritative check is server-side on the page and on each route.
- **Padlocks.** An assigned person sees the pages they hold and no others.
- **A grant that survives revocation in a cached session.** Revoking must take
  effect on the next page load, not on the next sign-in.
- **A silent access removal.** A page that admits STAFF by role today and joins
  the registry tomorrow takes access away from people who have it. That is
  sometimes correct, but it is never allowed to be a surprise.

## Decisions already made

### By the user

- The page sits at `/admin`. It is admin furniture.
- The gate is per-person assignment by an admin, revocable.
- An assigned person sees the page in **their own portal sidebar and chrome**,
  not in admin chrome, and not with a greyed-out admin sidebar. Chosen from
  three mocked options and stated to be the rule for every assigned page.
- The admin assigns from the **person's own row** — a column on the existing
  staff list with an edit panel behind it — rather than from a separate
  staff × pages grid.
- Scope covers staff **and ambassadors**, and the registry should include any
  page those two groups would plausibly be given.
- **No backfill.** Nobody can work the case queue after deploy until an admin
  assigns it. The user chose this over grandfathering current staff, knowing
  the queue goes dark in the interval. See *Deploy day* — this has consequences
  the plan must handle.
- **Fixing `/admin/volunteers` is in scope.** The ambassador assignment panel
  ships in this work, not later.
- **The admin identifies people by exact email search**, using the blind index
  that is already there. No identity reveal, no name on the row.

### By me, as the author of this document

A builder may overturn any of these with a reason, but should do so
deliberately.

- **The registry is defined in code, not data.** An admin picks from a fixed
  list rather than typing a path. An assignable page has to render sensibly in
  a non-admin shell and has to have had its data exposure looked at; neither is
  automatic, so "any path an admin types" would be a way to grant access to a
  page nobody checked.
- **Middleware defers, the page decides.** Middleware cannot do a database
  lookup cheaply, and a grant carried in the JWT would survive revocation until
  the next sign-in. So middleware lets STAFF and VOLUNTEER *through* to
  registry paths, and a server-side guard that reads the database makes the
  real decision. Middleware still refuses those roles for every non-registry
  `/admin` path, so a mistake in the guard cannot expose the rest.
- **The gate is keyed to the `role` enum, not `isStaff`.** They are separate
  columns. `/admin/staff` lists `isStaff = true`, which can include a person
  whose `role` is MEMBER — grantable from that list, and then bounced by
  middleware, which admits by role. The assignment panel must refuse, visibly,
  to grant to someone whose role cannot reach `/admin` at all.
- **A grant does not confer supervisor powers.** Release stays ADMIN and
  SUPER_ADMIN, as `src/lib/reviews/transition-response.ts` already has it.
- **`/staff/dashboard/reviews` becomes a 307 redirect to
  `/admin/chatrestore-cases`.** Temporary, not permanent, for the reason the
  existing redirect gives: a 308 is cached indefinitely and makes the address
  unusable if the page ever moves again.
- **Grants are recorded in a dedicated append-only table, not in `AuditLog`.**
  The first draft said `logAudit`. That is wrong for this: `src/lib/audit.ts`
  swallows its own errors, and its own comment says anything that must not be
  lost needs a row written in the same transaction as the thing it describes.
  With grants stored as rows and revocation as a deletion, a swallowed audit
  write would leave a revocation with no trace anywhere. This codebase already
  has the right pattern for access-control events — `case_access_events` and
  `review_claim_events` are append-only with database triggers rejecting UPDATE
  and DELETE. Grant and revoke events get the same treatment, written in the
  same transaction as the grant row.
- **A grant-aware gate goes on every data path a registry page drives,
  wherever that handler lives.** The first draft modelled this as `/api/admin`
  prefixes, generalising `STAFF_API_PREFIXES`. That does not reach three of the
  four dead links: `/api/events`, `/api/reports` and `/api/payroll` gate inline
  and are shared endpoints, not admin-page-private ones. They get a grant-aware
  branch beside their existing role check, not a widened role.
- **`/api/beneficiaries` gets the role check it never had.** It currently does
  `if (!session)` and nothing else, so every signed-in member can read it
  today. That is a pre-existing hole, not one this work creates, but this work
  is the first thing to touch that page and it should not leave it open.

## Deploy day

The user chose no backfill, which is the clean answer and has a cost the plan
must carry rather than discover.

At the moment this deploys, every staff member working the case queue loses it.
The queue has SLA deadlines — `SLA_MINUTES.URGENT` is 60 minutes — and the
overdue counter keeps climbing while nobody can open the page. Any case already
in flight stays claimed by a reviewer who can no longer reach it.

So the plan must treat assignment as a deploy step, not an afterthought:

1. Ship the mechanism with the registry's pages still gated as they are today.
2. Assign the case queue to the intended reviewers.
3. Flip the queue to grant-only in a second, small change.

If that is too much ceremony, the alternative is to deploy during a quiet
window with the assignment list prepared in advance and applied immediately.
Either way it is a named step with a named owner, and a deploy that forgets it
takes a clinical queue offline.

The same reasoning applies to any later page that moves from role-gated to
grant-gated. See *Rounds* below.

## Rounds

Several pages the user would plausibly want assignable — community moderation,
prayer circles, promotion requests — **already admit STAFF by role** in their
own handlers today. Putting them in the registry means switching them from
role to grant, which removes access from everyone who has it and, with no
backfill, removes it from everyone full stop.

Doing that to six surfaces at once, on the same deploy that takes the case
queue dark, is how an operations team loses a morning. So delivery is staged:

**Round one** — the mechanism, plus the pages that are *broken* today and
therefore have no access to remove: the case queue, and the six dead staff
links and tiles (beneficiaries, events, reports/programs, payroll, and the two
overview tiles). Nobody loses anything they currently have, except on the queue,
which is handled above.

**Round two** — pages that currently admit STAFF by role, moved one at a time,
each with its own list of who must be granted before the switch.

The registry supports the full list from round one. What is staged is which
pages are *wired to it*.

## Constraints the builder will hit

- **`src/app/admin/layout.tsx` is `'use client'`.** It cannot read the database
  to decide which shell to render. It needs splitting: a server layout that
  resolves the viewer and their grants, wrapping the existing client chrome.
  This is the largest single piece of the work.
- **`/admin/volunteers` is broken and must be fixed.**
  `src/app/api/users/route.ts` filters on `where.isAmbassador` and
  `where.isCoach`; **neither column exists on `User` in
  `prisma/schema.prisma`** — only `isStaff` does. Prisma rejects the query, the
  page's `.catch(() => {})` swallows it, and the list renders empty. The
  builder decides whether the fix is a column or a filter on `role =
  VOLUNTEER`; the latter is cheaper and matches how the gate is keyed.
- **`/api/users` returns no names,** by design: a row is a pseudonymous id plus
  `RevealMemberIdentity`. The assignment panel therefore identifies people by
  exact email through the existing blind index, per the user's decision. No
  name is rendered and nothing is written to the reveal log.
- **`PortalShell`** (`src/components/layout/PortalShell.tsx`) takes
  `sections: PortalNavSection[]`. Both the staff and ambassador layouts are
  `'use client'` with their sections as module-level constants.
- **`requireUser`** (`src/lib/session.ts`) returns `{ id, role, avatar, email,
  firstName, lastName }` and redirects to a login path. It knows nothing about
  roles; the page guard builds on it.
- **Middleware's `STAFF_API_PREFIXES`** already carves `/api/admin/reviews` and
  `/api/admin/escalations` down to a STAFF floor. Those two should end up
  expressed through the registry rather than beside it.
- **`ROLE_HIERARCHY` in middleware is numeric; VOLUNTEER is 3, STAFF is 4.**
  The existing check passes anyone at or above the lowest required level.
  Grants are not hierarchical and must not be routed through that comparison —
  an ambassador's grant must not be satisfiable by "is at least VOLUNTEER".
- **Several registry pages have no server-side auth at all today** and rely
  purely on middleware: `content-approval`, `community-moderation`,
  `group-applications`, `prayer-circles`, `promotions`. For those the new guard
  is load-bearing on first contact, not a second layer. Worth extra care in
  review and a test each.
- **Integration tests** need Postgres on `localhost:5433` (Docker `myvow-pg`)
  and `npm run test:db:reset` before a full run. Migrations come from
  `npm run db:new-migration` / `prisma migrate diff`, never `prisma db push` —
  `npm run db:push` is a script that refuses. Run `npm run db:check` for drift
  and classify the new tables for residency the way other operational tables
  are classified.

## Shape of the work

Orientation, not a plan. The plan comes next.

**Data.** `AdminPageGrant { id, userId, pageKey, grantedById, createdAt }`,
unique on `(userId, pageKey)`, with a `User` back-relation. Alongside it an
append-only `AdminPageGrantEvent` with the UPDATE/DELETE-rejecting trigger that
`case_access_events` uses, written in the same transaction as the grant or the
deletion.

**Registry.** A module exporting the assignable pages: stable `key`, `href`,
label and one-line description for the panel, sidebar icon, the data paths the
page drives (wherever they live), which portals may be granted it, and whether
it is wired in round one or round two.

**Guard.** A server helper — `requireAssignablePage(pageKey)` — resolving the
viewer, returning them if ADMIN or SUPER_ADMIN, returning them if they hold a
grant, redirecting to `/unauthorized` otherwise. A matching helper for API
handlers returning 401 in the shape the existing routes use.

**Middleware.** Registry paths admit STAFF and VOLUNTEER to the page guard
rather than refusing them outright. Everything else in `/admin` keeps the ADMIN
floor exactly as it is.

**Chrome.** `src/app/admin/layout.tsx` splits into a server layout plus the
existing client chrome. ADMIN and SUPER_ADMIN get today's sidebar, unchanged. A
STAFF or VOLUNTEER viewer gets their own `PortalShell` with their granted pages
under **Administration**.

**Sidebars.** The staff layout's four hardcoded links come out; the section is
built from grants. The ambassador layout gains the same section. The two dead
overview tiles are fixed or removed.

**Admin UI.** `/admin/staff` gains an **Assigned pages** column and an edit
panel, with email search to confirm who a row is. `/admin/volunteers` gains the
same, once its list works. One API route behind both.

**The queue.** The real page returns to `/admin/chatrestore-cases`;
`/staff/dashboard/reviews` becomes the redirect. Its `STAFF_ROLES` check
becomes the grant guard (on the round-one/round-two schedule above). The admin
sidebar entry loses `leavesAdmin`. The staff dashboard tile and
`src/app/coach/provider-dashboard/page.tsx` point at the new address.

### Which pages go in the registry

*Round one, wired* — case queue, beneficiaries, events, reports, payroll.
These are broken today, so nobody loses access.

*Round two, registered but not yet switched* — church briefings, contact
messages, content approval, community moderation, group applications, group
oversight, prayer circles, promotion requests, volunteers, media, blog,
bookings, course reviews. Each needs its own "who must be granted first" list.

*Never assignable* — users, staff, settings, audit log, access grants,
withdrawals, wallets, shop fee, boost pricing, revenue, mission-critical
metrics, disputes, platform fee. Money, identity and access-control surfaces;
granting one is close to granting ADMIN. The registry should make adding one of
these awkward rather than a one-line edit.

Anything unlisted is not assignable until someone adds it deliberately.

### Pages needing a look before they are wired

- **`/admin/payroll`** is "My Payroll" in the staff sidebar and "Payroll" in
  the admin sidebar. If the page is not scoped to the viewer, granting it hands
  someone everyone's salary. Check before it ships as assignable; it is in
  round one, so this is a blocker, not a note.
- **`/admin/events`, `/admin/blog`, `/admin/prayer-circles`,
  `/admin/community`, `/admin/group-oversight`** each duplicate a label the
  portal sidebars already carry. For each, decide whether the admin page is a
  different job (oversight over everyone) or the same job twice. If the same,
  it leaves the registry. `src/lib/groups/oversight.ts` already admits
  VOLUNTEER and COACH by its own guard, which suggests group oversight is
  already solved and does not need a grant.

## Open for the builder

- Whether the **Administration** section renders at all for a person with no
  grants (my instinct: no section rather than an empty one).
- Where a granted ambassador's **Administration** section sits in their
  sidebar order.
- Whether the case queue keeps a tile on the staff dashboard overview, and
  what it links to now.
- Whether round two is this plan's tail or a separate piece of work.
