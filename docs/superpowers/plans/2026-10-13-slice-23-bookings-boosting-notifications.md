# Slice 23 implementation plan

**Design:** `../specs/2026-10-13-slice-23-bookings-boosting-notifications-design.md`
**Branch:** `claude/peaceful-hamilton-seigcm`

## Session constraints

- **No Postgres in this session.** `migrate diff`, `migrate deploy`, `db:check` and every
  `*.integration.test.ts` cannot run. Migration SQL is hand-written and reviewed by reading.
- **Verification available here:** `npx tsc --noEmit`, `npm run lint` (`--max-warnings 0`),
  and `npx jest --testPathIgnorePatterns integration` (210 suites, green at baseline).
- **Every new Prisma model goes in `MODEL_CLASSIFICATION`** or
  `__tests__/residency-classification.test.ts` fails the build.
- **Ownership is fail-closed:** another user's row is a 404, never a 403.
- **Components holding state or passing lucide icons to children need `'use client'`**, or the
  page renders blank at the RSC boundary.
- Commit after each task.

## Review focus

Input classes the happy path does not exercise. Each is pinned to the task that owns it.

1. **A coach with fewer than 11 bookings** must have her analytics buckets WITHHELD, not
   rendered as a confident rate from two samples -- Task 4.
2. **Complementary suppression:** withholding one bucket while its siblings and the total
   remain lets the withheld value be recovered by subtraction -- Task 4.
3. **A non-admin posting to the boost-pricing route** must be refused at the API, not merely
   hidden in the sidebar -- Task 5.
4. **A seller marking a product physical** must be refused server-side; `/shop` is digital
   only on the seller path, and a defaulted checkbox is not a guard -- Task 3.
5. **A paid listing rejected after approval** must not have been charged -- the fee falls due
   on approval, never on submission -- Task 7.
6. **A notification category with no `DEFAULT_PREFS` row** must fall back to both channels off
   rather than throw inside `notify()` -- Task 1.
7. **`AccountSettings` for client, staff and ambassador** must be unchanged in behaviour when
   the coach-only props are absent -- Task 8.
8. **Another coach's booking id** on any coach-facing booking route must be a 404 -- Task 2.

## Tasks

### Task 1: notification categories and the event catalogue
- Extend `CATEGORIES` and `DEFAULT_PREFS` in `src/lib/notifications/categories.ts` with
  `bookings`, `schedule`, `store`, `earnings`, `forum`, `testimonials`, `moderation`,
  `support`.
- New `src/lib/notifications/events.ts`: a pure registry of every alert, each naming its
  category, eligible roles and deep link. No database import.
- Move the five direct `prisma.notification.create` call sites onto `notify()`.
- Repoint `booking.ts` / `schedule.ts` off `category: 'group'` onto `bookings` / `schedule`.
- Tests: catalogue completeness per role, unknown-category fallback, every registry link
  non-empty and every category real.

### Task 2: coach My Bookings
- `src/lib/coach/bookings-view.ts`: one reader joining booking requests and appointments.
- `/coach/provider-dashboard/bookings` page + nav item; shares the dataset with My Schedule.
- Fail-closed ownership on every route touched.

### Task 3: schema + migration
- `Product`: `sellerUserId`, `sellerApprovedAt`, digital-only seller constraint.
- `BoostPricing`: `label`, `description`, `isActive`, `sortOrder`.
- New `BoostPurchase` (buyer, entity type + id, price paid, starts/ends, status).
- New `CoachStorefrontSectionKind.WORK`.
- `MODEL_CLASSIFICATION` entries; hand-written migration SQL with a comment saying why.

### Task 4: bookings analytics
- `src/lib/analytics/bookings.ts` in the style of `analytics/queries.ts`: fixed registry,
  no free-text surface, every bucket through `suppressSmallCells`.
- Tests pinning review-focus items 1 and 2.

### Task 5: admin Bookings + Boosting pages
- `/admin/bookings`: log book (status/coach/service/date filters, displayName only) plus the
  analytics panels. `/api/admin/bookings`.
- `/admin/boosting`: real editor over the boost catalogue + campaign list. Extend
  `/api/admin/boost-pricing` to validate and to carry the new fields.
- Both into `ADMIN_NAV`. Retire the `/admin/boost-pricing` mockup.

### Task 6: boost store in settings
- Shared `BoostStore` component in `AccountSettings`, so boosting is reachable from every
  role's settings page. Writes a `BoostPurchase`; wallet path real, `CARD` path still a
  labelled simulation.

### Task 7: coach Programs, Events, Shop
- Programs: browse `/programs` listings, create/view/submit own via `ProgramListing` +
  `PromotionRequest`. Wire the public `/programs` page to `ProgramListing`.
- Events: same shape over `Event` + `PromotionRequest`.
- Shop: sell digital products into `/shop` (server-enforced digital), and buy tools.
- Fee due on approval, not submission; fee read from an admin-editable row.

### Task 8: Set your store
- `AccountSettings` gains optional `hideEvents` and `leadCard` props; only the coach passes
  them. Other roles byte-identical in behaviour.
- `/coach/provider-dashboard/settings/store`: storefront editor plus about, services,
  booking, digital products, reviews, credentials, current/completed work.
- `WORK` section kind rendered in `CoachProfileView` and offered in `SectionList`.

### Task 9: Group Oversight into the dashboards
- Thin routes mounting `GroupOversightTable` in the coach, ambassador and admin layouts.
- `/oversight/groups` becomes a per-role redirect. Both sidebars repointed; admin gains the item.

### Task 10: verify and ship
- `tsc`, `lint`, unit suites. Commit per task. Open the PR.

---

## What shipped (2026-10-14)

Nine commits on `claude/peaceful-hamilton-seigcm`, one per task. All ten tasks
done, with the deviations below.

| Task | Outcome |
|---|---|
| 1 Notification categories + catalogue | Done. 15 categories, 50 alerts, bell in all five dashboards. |
| 2 Coach My Bookings | Done, plus a nav item. |
| 3 Schema + migration | Done, and two columns wider than planned (see below). |
| 4 Bookings analytics | Done. 11 reviewed queries, suppression and rate withholding tested. |
| 5 Admin Bookings + Boosting | Done. `/admin/boost-pricing` retired. |
| 6 Boost store in settings | Done. |
| 7 Coach Programs / Events / Shop | Done, plus wiring the public `/programs` page. |
| 8 Set your store | Done. `WORK` section kind rendered. |
| 9 Group Oversight into dashboards | Done. Admin gained the item it never had. |
| 10 Verify | `tsc` clean, `lint` clean, 221 unit suites / 3204 tests green. |

### Deviations from the plan

- **Two extra columns.** `CoachProfile.boostedUntil` and
  `CoachService.boostedUntil` were not planned. The catalogue priced
  COACH_PROFILE and COACH_SERVICE, and neither table had the column, so those
  two prices would have taken money and done nothing. The exhaustive switch in
  `api/boost/payment` refused to compile, which is what it is for.
- **`ProgramListing` gained `isFree` / `priceCents` / `currency`.** The
  free-or-paid rule had nothing to read on that model.
- **The public `/programs` page was in scope after all.** It never read
  `ProgramListing`, so an approved program went live into a page that could not
  show it.
- **`notify()` did not need changing**, only its categories and its callers.
- **`case-handoff` was deliberately NOT moved onto `notify()`.** The reasoning
  is in a comment at the call site: an email subject or lock-screen push saying
  a handoff has been proposed discloses that the person is in counselling.
- **Listing fee AMOUNTS were left where they are.** `PROMOTION_FEE_TIERS`
  carries a placeholder schedule and an owner-flagged TODO from Slice 2. The
  owner's rule in this brief is about free-versus-paid, which is implemented;
  moving the amounts into admin config is still open and still flagged there.

### Bugs found and fixed on the way

Each is described in the commit that fixed it.

1. `api/boost/payment` debited the wallet and THEN threw on an unsupported
   entity type -- a bad request charged the buyer and returned a 500.
2. The same route checked no ownership: a signed-in member could boost
   somebody else's blog post.
3. `/admin/boost-pricing` accepted any `entityType` string, so a typo created
   a priced boost type no code could apply.
4. The notifications page rendered `n.read`, a field that does not exist. Every
   row always looked unread, mark-all-read appeared to do nothing, and the
   `link` every `notify()` call passes was ignored.
5. `content-approval` read `authorId` only for blog posts, so an event
   submitter was never told the outcome of their own submission.
6. `isBoosted` on a coach listing read `isFeatured` alone, so a coach who paid
   for a boost got the placement and never the badge.

### Before the integration suites will pass

There is no Postgres in a cloud session, so the migration is hand-written and
reviewed by reading rather than generated. The owner must run:

```bash
npx prisma migrate deploy
npm run db:check        # confirms migrations still rebuild the schema
npm run test:db:reset   # or unrelated suites fail with "column does not exist"
npm test                # NOT `npx jest --runInBand ...` -- see below
```

**Correction (2026-10-14).** The last line of this block originally read
`npx jest --runInBand --testPathIgnorePatterns "/node_modules/"`, copied from
the slice-22b1 plan but with its second ignore pattern (`"\.claude"`) dropped.
Run that way, the suite dies with `FATAL ERROR: Reached heap limit` partway
through -- which is a crash, not a test failure, so it yields no verdict on
anything. Two reasons, both now fixed in `jest.config.js`:

- A CLI `--testPathIgnorePatterns` array **replaces** the configured one rather
  than extending it. Passing a shorter list re-enabled the duplicate repo
  checkouts under `.claude/worktrees/` and `.kilo/` *and* dropped the
  patterns `next/jest` generates. `.claude/worktrees/` was also missing from
  the config's own ignore list.
- `--runInBand` runs every suite in Jest's own process, so nothing recycles.
  The suite leaks MessagePorts by design (see the `forceExit` note in
  `jest.config.js`), and the heap reaches **1114 MB on the non-integration
  half alone** against a ceiling near 2 GB. `maxWorkers: 1` in the config
  already provides the serial execution the integration suites need, and
  `workerIdleMemoryLimit: '1024MB'` now caps the worker. Measured peak with
  recycling on: **505 MB**, same 3204 tests passing.

So: `npm test`, no flags.

**Keep the hand-written CHECK constraint** at the foot of the migration
(`products_seller_digital_only`). It is invisible to `schema.prisma`, so a
regenerated `migrate diff` will not contain it and `db:check` will not report
its absence as drift.
