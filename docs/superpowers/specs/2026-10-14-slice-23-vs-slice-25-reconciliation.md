# Slice 23 (PR #13) against slice-25a/b/c, and why CI has never run

**Date:** 2026-10-14
**Written for:** the repository owner, to decide what merges and in what order.
**Nothing in this document has been acted on.** No code was changed to
accommodate any of it.

## Why this exists

PR #13 (`claude/peaceful-hamilton-seigcm`) was built from `main` at `2c4af1b`.
Three branches pushed on 12 October implement overlapping work, were never
opened as pull requests, and are not on `main` -- so none of it was visible
from the working tree while #13 was being written.

## The three branches are one lineage, not three

They are **stacked**, each containing the one before:

```
main (2c4af1b)
  └── slice-25a-dashboard-oversight   64df9df   12 files,  +143
        └── slice-25b-notifications   480cda1   70 files, +2515
              └── slice-25c-coach-listings  f1b127a   96 files, +4973
```

So `slice-25c-coach-listings` is the whole earlier body of work, and the other
two are intermediate points in it. There is one thing to compare against, not
three.

| | PR #13 | slice-25c (tip) |
|---|---|---|
| Files changed | 78 | 96 |
| Insertions | 9,077 | 4,973 |
| Files in common | 24 | 24 |

## What is only in PR #13

None of this exists on any slice-25 branch, and the slice-25 migrations touch
**none** of the tables it adds to (`products`, `boost_pricing`,
`boost_purchases`, `coach_profiles`, `coach_services` -- zero references). It
is cleanly additive.

- **Admin Bookings log book** -- `/admin/bookings`, `lib/analytics/bookings.ts`
  (11 reviewed queries), `bookings-log.ts`, rate withholding, the suppression
  tests. Nothing comparable on the other side.
- **Boosting end to end** -- the catalogue (`lib/boost/catalogue.ts`),
  `BoostPurchase` receipts, the admin editor, the buyer's store on every
  settings page, and live-boost placement ranking. The other side does not
  touch boosting at all.
- **The marketplace seller** -- `Product.sellerUserId`, `sellerApprovedAt`,
  `rejectionReason`, the `products_seller_digital_only` CHECK constraint, and
  the coach's selling half of Shop. **slice-25c leaves the coach Shop page on
  the `AICreator` stub** (two references), so this is unique.
- **Set your store** -- the settings page, the `AccountSettings` slot props,
  the `WORK` storefront section and `lib/coach-storefront/work.ts`.
- **Coach My Bookings** -- `/coach/provider-dashboard/bookings` and
  `lib/coach/bookings-view.ts`.

## What is only in slice-25c, and is better than #13

Three places where the earlier work is ahead, and one where it is simply
larger.

### 1. Notification producers: 30 call sites against #13's 17

slice-25c wires events that #13 does not touch at all: course reviews, group
applications, coach applications, course publishing, coach messages, product
reviews, direct conversations, friends chat, support tickets, testimonials,
coach-forum posts, contact messages, course sales, and the Stripe webhook. It
has an `emit.ts` that resolves recipients and roles once, and a `links.ts` that
holds the per-role destinations.

#13 built a *catalogue* (`lib/notifications/events.ts`) describing 50 alerts and
wired comparatively few of them. The catalogue is documentation with tests; the
other side is working plumbing. **The plumbing is worth more.**

### 2. Severity, an entire dimension #13 does not have

`Notification.severity` (`INFO` / `ACTION` / `URGENT`), an `AlertsStrip` on
every dashboard home, and per-dashboard notification centre pages with
unread/alert/category filters and paging. #13 has a bell and nothing else.

slice-25c also **deletes** the old `/notifications` page and redirects to each
dashboard's own centre. #13 instead fixed that page's `n.read` bug (a field
that does not exist, so every row always rendered unread). Deleting the page
makes the bug moot, which is the better answer -- the fix in #13 is only
needed if that page survives.

### 3. `ListingFee`, which #13 deliberately left undone

```prisma
model ListingFee {
  entityType PromotionEntityType @unique
  priceCents Int
  currency   String @default("USD") @db.VarChar(3)
  isActive   Boolean @default(true)
  ...
}
```

Admin-set per listing type, keyed on the typed enum, frozen onto the request at
checkout, with an admin UI and a webhook that only publishes on a charge
matching the frozen fee. #13 implemented the owner's free-versus-paid rule but
left the amounts as the Slice-2 placeholder in `PROMOTION_FEE_TIERS` with its
original TODO. **slice-25c closes that.**

### 4. A gap neither closes, which slice-25c at least found

slice-25c's commit flags that **paid member and coach events cannot sell
tickets**: ticket money is platform-settled with no payout to the organiser.
#13 does not address this and did not notice it. It is a real hole in the paid
event path and should become its own issue whichever branch wins.

It also carries integration tests (`listings-flow`, `notifications-flows`,
`promotion-request-state`, `coach-booking`, `coach-schedule`,
`group-oversight`) that no cloud session can run.

## The one hard conflict

**`program_listings` gets the same columns twice, and the replay breaks.**

| | slice-25c `20261012190000_coach_listings` | PR #13 `20261013120000_...` |
|---|---|---|
| `isFree` | `BOOLEAN NOT NULL DEFAULT true` | same |
| `priceCents` | `INTEGER NOT NULL DEFAULT 0` | same |
| `currency` | `VARCHAR(3) NOT NULL DEFAULT 'USD'` | `TEXT NOT NULL DEFAULT 'USD'` |
| also | `deliveryMode`, `endDate`, `imageUrl`, `location` | -- |

#13's three columns are a strict **subset** of slice-25c's seven, and #13's
migration is timestamped a day later. So if slice-25c merges first, #13's
migration replays after it and **fails on a duplicate column** -- `db:check`
would catch this the moment CI works. slice-25c's version is also the richer
one. There is nothing to salvage in #13's half of this; it should simply go.

## The one soft conflict

**The two category taxonomies diverge, and the column is a free-text string.**

| slice-25c (12) | PR #13 (15) |
|---|---|
| `bookings`, `sales`, `reviews`, `approvals`, `admin` | `bookings`, `schedule`, `store`, `earnings`, `forum`, `testimonials`, `moderation`, `support` |

`NotificationPreference.category` is a `String`, so preference rows written
under one taxonomy are meaningless to the other's code -- the person's setting
silently stops applying rather than failing loudly. Mapping is mostly
straightforward (`sales`+`earnings`, `approvals`+`store`, `admin`+`moderation`),
but #13 has `schedule`, `forum` and `support` with no equivalent, and
slice-25c has no `support` bucket at all. **This needs one deliberate merge
pass, not a pick.**

## Convergent design (same answer, reached twice)

Worth noting because it suggests both readings of the brief were sound, and
because the filenames collide:

- `src/lib/groups/oversight-routes.ts` -- both created it, same name.
- `src/components/notifications/NotificationBell.tsx` -- both created it.
- `/coach/provider-dashboard/group-oversight`,
  `/ambassador/dashboard/group-oversight`, `/admin/group-oversight` -- both
  chose these exact paths.
- `GroupOversightPanel` (#13) and `GroupOversightView` (25a) are the same idea.
- Both repointed booking notices off `category: 'group'` for the same reason.

## Recommendation

**Merge slice-25c first; rebase #13 onto it with its duplicated parts dropped.**

The earlier work is better where the two overlap (producer coverage, severity,
listing fees, the richer program listing) and #13 is entirely additive
everywhere else. Concretely, from #13:

- **Drop** the `program_listings` columns -- take slice-25c's seven.
- **Drop** the `AICreator` replacement for Programs and Events -- slice-25c's
  listing studio is the fuller version and is already wired to `ListingFee`.
- **Drop** the `/notifications` page fix -- slice-25c deletes that page.
- **Reconcile**, do not pick, the category taxonomies.
- **Reconsider** `lib/notifications/events.ts`: once `emit.ts` and `links.ts`
  exist, the catalogue is either redundant or becomes their index. Not both.
- **Keep** everything in "only in PR #13" above, unchanged. None of it
  conflicts.

Retiring #13 wholesale would lose admin Bookings, all of boosting, the
marketplace seller column, the coach's selling Shop, and Set your store.
Retiring slice-25c wholesale would lose 13 notification producers, severity,
`ListingFee` and six integration suites. Neither is the cheap option; the
rebase is.

---

# Why CI has never run

**Conclusion: no workflow has executed in this repository since 2 September
2026. This is a repository or organisation setting, not a code defect, and a
pull request cannot fix it.**

## What the evidence says

Every one of the last 85 runs -- on `main`, on `scripture-integrity`, on each
`slice-*` branch, and on #13 -- has:

- `conclusion: "startup_failure"`
- `workflow_id: 348618349`
- `name: ""`, `path: "BuildFailed"`
- `created_at` equal to `updated_at`: a zero-second run
- **zero jobs**, so no logs exist to read

That workflow id is not one of the repository's workflows:

| id | name | path | state |
|---|---|---|---|
| 348618201 | Schema drift | `.github/workflows/schema-drift.yml` | active |
| 366752098 | Terraform Validation | `.github/workflows/terraform.yml` | active |
| 366752145 | Dependency Graph | dependabot | active |
| **348618349** | *(empty)* | **`BuildFailed`** | **deleted** |

`348618349` is GitHub's **synthetic placeholder**, created when it cannot build
the workflow set for an event and has nowhere to attach the run. It was created
`2026-09-02T10:05:14-07:00` -- **twelve seconds after** `Schema drift` was
registered at `10:05:02`. So the very first event after that workflow landed
failed to build, and every event since has gone to the placeholder instead.

`Schema drift` itself reports **0 runs, ever**.

## What has been ruled out

- **Not a YAML error.** Both files parse, and only those two exist on `main`
  (checked against the default branch over the API, not the local clone, which
  is shallow at 60 commits).
- **Not a missing lockfile.** `npm ci` and `cache: npm` both need
  `package-lock.json`; it is present.
- **Not introduced by any branch.** It predates all of them and is identical on
  `main`.
- **Not fixable from a pull request.** Nothing in `.github/` is wrong.

## Ranked causes, and where to look

1. **Actions permissions policy blocking the actions used.** Most likely.
   `schema-drift.yml` uses `actions/checkout@v4` and `actions/setup-node@v4`.
   If the policy is "Allow enterprise actions only" or "Allow local actions
   only", resolving those fails at build time and produces exactly this
   signature.
   **Check:** Settings → Actions → General → *Actions permissions*. It needs
   "Allow all actions and reusable workflows", or an allow-list including
   `actions/*`.

2. **An organisation-level policy overriding the repository.** Same failure,
   set one level up, and not visible in the repository's own settings.
   **Check:** the organisation's Settings → Actions → General, then the
   repository's own page for the "disabled by your organization" banner.

3. **Billing or a spending limit.** For a private repository, exhausted
   included minutes or a zero spending limit stops runs. Usually reported as a
   billing failure rather than `startup_failure`, so this is third.
   **Check:** Settings → Billing → *Plans and usage* → Actions minutes, and the
   spending limit.

4. **Actions disabled for the repository.** Normally produces no run records at
   all rather than failed ones, which is why it is last -- but it is one click
   to confirm.
   **Check:** Settings → Actions → General → "Disable Actions".

The run page itself will state the reason in a banner the API does not expose:
<https://github.com/nicefacer/myvow/actions/runs/38498592225>. That is the
fastest single thing to look at.

## Why this matters beyond a red tick

`schema-drift.yml` runs `npm run db:check`, which replays the full migration
history into a throwaway Postgres and diffs the result against
`schema.prisma`. It exists because thirty tables once reached the database
through `prisma db push` and were never captured in a migration.

It has not run since it was added. It would have caught the
`program_listings` duplicate-column collision documented above the moment both
branches existed. It is also the only automated check on the hand-written
migration in #13, since a cloud session has no Postgres.
