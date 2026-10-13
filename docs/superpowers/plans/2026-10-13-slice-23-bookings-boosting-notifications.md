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
