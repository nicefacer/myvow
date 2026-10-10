# Slice 22: Coach storefront, gig pipeline and My Bookings

Owner-confirmed 2026-10-10. Plain ASCII only: non-ASCII characters are
transliterated in this repository.

## 1. What already exists

This slice extends work already on `main`. Nothing here is a rebuild.

**My Services (slices 9-12).** `CoachProduct` with `CoachProductPackage`
(BASIC/STANDARD/PREMIUM, `priceCents`, `deliveryDays`), `CoachProductBenefit`,
`CoachProductExtra`, `CoachProductFaq`, `CoachProductMedia`,
`CoachProductReview`. A four-step wizard at
`/coach/provider-dashboard/pricing/new` and `[productId]/edit`, a repository in
`src/lib/coach-products/products.ts` with per-owner scoping, and public pages at
`/meet-your-coach/[handle]/[productSlug]`. `DiscountCode` per counselor.

**Storefront rendering.** `CoachProfileView` renders a FIXED layout from
`CoachProfile`: cover banner, identity card (avatar, name, title, rating,
location, languages, starting rate, accepting-clients), About, products,
courses, credentials, testimonials, and a Sessions sidebar.

**The money rail.** `EscrowTransaction` is mature: `platformFeeBps` frozen at
booking, the real processor fee read from Stripe and never estimated,
auto-release, `DisputeClaim`, and an append-only `EscrowAuditTrail` enforced by
trigger. `PAYMENT_KINDS` in `src/lib/escrow/payment-kinds.ts` is the one table
mapping every payment to its settlement. Slice 11's `coach_course` kind is the
precedent for a COACH-OWNED sale: `CoachCourseSale`, a refund hold, and
`runCoursePayouts` driven by `/api/cron/course-payouts`.

**Boost.** Already built end to end for other entities: `PromotionRequest`
(with AI moderation via `moderatePromotionRequest`), the `promotion_fee` payment
kind, `PROMOTION_FEE_TIERS` (STANDARD $25/7 days, FEATURED $75/30 days), and
`boostedUntil` on the promoted entity.

**Schedule (slices 20a/20b).** `CoachAvailability`, `CoachTimeOff`,
`CoachAppointment`, `BookingRequest`, all serialised under the per-coach
advisory lock `coach-schedule:<coachUserId>`.

## 2. Root causes this slice fixes

**A coach cannot obtain a `CoachProfile` at all.** `coachProfile.create` appears
nowhere in `src/`. There is no API route and no dashboard page. The only code
that creates one is `scripts/rehearse-backfills.ts`, a backfill rehearsal.
Because My Services gates its "New product" button on `profile`, every coach
sees the dead end "Set up your public coach profile first" with no link to
anywhere. The storefront has been unreachable since it shipped: no coach can
list a product, and no coach can enter the directory.

**A coach product cannot be bought.** `ProductView`'s "Book now" points at
`/coach/checkout?productId=...&packageId=...`, and that page ignores both
parameters: it is a membership checkout that sells Covenant Stander / Miracle
Mirror through mock Payoneer and Flutterwave routes. No order record exists for
a `CoachProduct`, so there is nothing for a bookings page to read.

## 3. Scope and decisions

In scope: the storefront template builder (B), the gig pipeline (C), and the My
Bookings page with all seven sections. My Schedule is NOT changed.

Owner decisions, 2026-10-10:

1. **My Schedule stays calendar-only** -- appointments, availability, time off.
   All gig delivery lives on My Bookings, so the two pages never overlap.
2. **My Bookings ships all seven sections**, with counters that read **zero**
   rather than demo data, so a coach's numbers start from the real zero and
   grow. No invented or sample figures anywhere.
3. **ChatRestore is included in the coach membership** (slice A, already landed:
   `ROLE_PLAN_FLOOR` in `src/lib/plans.ts`).

Two assumptions taken for this draft, flagged for the review gate because they
are the owner's calls, not the implementer's:

- **A1. The money rail mirrors `coach_course`, not full escrow.** A new
  `CoachProductOrder` table and a `coach_product` payment kind, copying Slice
  11: the buyer pays the platform account, a refund hold runs, then
  `gross - take - real processor fee` transfers to the coach's connected
  account. Chosen because it is proven, needs no migration against the
  populated `escrow_transactions`, and already has a payouts-cron pattern. The
  cost is that product buyers get no dispute-claim or two-party-completion
  protection. If high-value gigs need that, the alternative is adding
  `coachProductId`/`coachProductPackageId` to `EscrowTransaction` instead.
- **A2. A DRAFT `CoachProfile` is auto-created when an admin approves a coach
  application**, handle derived from their name, `isPublished: false`. The coach
  then fills it in and publishes. A one-off backfill gives every
  already-approved coach a DRAFT profile, since otherwise existing coaches stay
  stuck.

Out of scope: changing `CoachService`, its escrow relations, or any existing
escrow row; the membership checkout page; search ranking itself (only its
measurement).

## 4. Part B: storefront template builder

### 4.1 Profile creation (the unblock)

- `src/lib/coach-storefront/profile.ts`: `ensureProfileForUser(userId)`, which
  creates a DRAFT `CoachProfile` with a unique handle via the existing
  `uniqueSlug` helper in `src/lib/coach-products/slug.ts`.
- Called from the approval path in
  `src/app/api/admin/coach-applications/route.ts`, inside the same work that
  sets `role: 'COACH'`.
- `scripts/backfill-coach-profiles.ts`: one DRAFT profile per existing COACH
  without one. Idempotent, reports counts, changes nothing else.
- New page `/coach/provider-dashboard/storefront` plus
  `/api/coach/storefront` (GET/PATCH) for the profile fields the coach owns:
  `displayName`, `title`, `about`, `avatar`, `coverImage`, `location`,
  `languages`, `specialties`, `startingRate`, `acceptingClients`, and publish.
- My Services' empty state gains the link that is missing today: "Set up your
  storefront" pointing at that page, instead of a sentence with nowhere to go.

Handle changes are deliberately NOT offered after first publish: the handle is
the public URL, and silently breaking a coach's shared links is worse than
making the handle permanent. An admin can change it.

### 4.2 The customizable template

A coach arranges sections rather than editing a fixed page.

```
model CoachStorefrontSection {
  id         String
  profileId  String   // CoachProfile, onDelete: Cascade
  kind       CoachStorefrontSectionKind
  isVisible  Boolean @default(true)
  sortOrder  Int     @default(0)
  /// Coach-authored overrides: heading, body, and kind-specific settings.
  /// Validated per kind at the API boundary, never trusted from the client.
  settings   Json    @default("{}")
  @@unique([profileId, kind])
}

enum CoachStorefrontSectionKind {
  BANNER        // cover image, headline, subheadline
  IDENTITY      // avatar, name, title, rating, location, languages, rate
  ABOUT
  SERVICES      // published CoachProducts
  COURSES
  CREDENTIALS
  TESTIMONIALS
  FAQ
  CONTACT_CTA
}

enum CoachStorefrontTheme { PLUM, LEAF, ROSE, SLATE }
```

`CoachProfile` gains `theme CoachStorefrontTheme @default(PLUM)`.

`@@unique([profileId, kind])` means one section of each kind, deliberately: a
coach arranges and customises a fixed palette of sections rather than composing
arbitrary blocks. It keeps every section's `settings` shape knowable, and keeps
the public page's structure predictable for the directory and for SEO. If
repeatable blocks are wanted later, the constraint is dropped and a `label` is
added -- no data migration of existing rows is needed.

`BANNER` and `IDENTITY` have `isVisible` forced true at the API boundary: a
storefront with no name and no picture is not a storefront, and letting a coach
hide both produces a page that cannot convert.

`CoachProfileView` is refactored to read the section rows and render in
`sortOrder`, falling back to the current fixed order when a profile has no rows
yet -- so every existing published profile renders exactly as it does today
with no backfill required. `settings` is read through a per-kind parser, so an
unknown key or a wrong type renders the default rather than breaking the page.

The editor at `/coach/provider-dashboard/storefront` lists sections with
show/hide, reorder and per-section fields, plus a theme picker and a "Preview"
link to the real page. Reorder is a single PATCH of the whole ordered list, not
one request per move, so a half-applied drag cannot leave two sections sharing
a `sortOrder`.

## 5. Part C: the gig pipeline

### 5.1 Order model

```
model CoachProductOrder {
  id          String
  productId   String   // CoachProduct, onDelete: Restrict
  packageId   String   // CoachProductPackage, onDelete: Restrict
  buyerUserId String   // User, onDelete: Restrict
  counselorId String   // the selling coach's registry row (paid account)

  /// Snapshotted at purchase so later edits to the product cannot move what
  /// was bought or what it cost.
  titleSnapshot    String
  packageSnapshot  Json

  grossCents        Int
  currency          String
  platformFeeBps    Int
  platformTakeCents Int
  processorFeeCents Int?
  coachPayoutCents  Int?

  status   CoachProductOrderStatus @default(PENDING)
  /// deliveryDays from the package, resolved at payment.
  dueAt    DateTime?

  stripeCheckoutSessionId String? @unique
  stripePaymentIntentId   String? @unique
  stripeTransferId        String? @unique
  stripeRefundId          String? @unique

  paidAt        DateTime?
  startedAt     DateTime?
  deliveredAt   DateTime?
  acceptedAt    DateTime?
  transferAfter DateTime?
  transferredAt DateTime?
  refundedAt    DateTime?
  lastTransferError String?

  @@index([counselorId, status])
  @@index([status, transferAfter])
}

enum CoachProductOrderStatus {
  PENDING     // checkout started, not paid
  PAID        // just landed
  DELIVERING  // coach has started
  DELIVERED   // coach says done, awaiting buyer
  ACCEPTED    // buyer accepted, or the acceptance window lapsed
  REFUNDED
  CANCELLED
}
```

Legal transitions live in one pure, database-free table
(`src/lib/coach-products/order-state.ts`), mirroring
`src/lib/escrow/state.ts`, so no route can invent an edge:

```
PENDING    -> PAID, CANCELLED
PAID       -> DELIVERING, REFUNDED, CANCELLED
DELIVERING -> DELIVERED, REFUNDED
DELIVERED  -> ACCEPTED, DELIVERING   // buyer can send it back once
ACCEPTED   -> REFUNDED               // admin only, before transfer
REFUNDED, CANCELLED -> (terminal)
```

The money only moves on `ACCEPTED` plus an elapsed hold. `DELIVERED ->
DELIVERING` exists because a buyer rejecting delivery must not be a dispute: a
coach fixing the work is the normal case.

Two windows, both environment-overridable and both defaulting to Slice 11's
course values so there is one number to reason about across the platform:

- `COACH_PRODUCT_ACCEPTANCE_DAYS` (default 3) -- how long a `DELIVERED` order
  waits for the buyer before a cron moves it to `ACCEPTED`. A buyer who never
  returns must not strand a coach's payout indefinitely.
- `COACH_PRODUCT_PAYOUT_HOLD_DAYS` (default 7, matching
  `COURSE_PAYOUT_HOLD_DAYS`) -- how long after `ACCEPTED` before the transfer,
  so a refund is still possible before any money leaves.

### 5.2 Money path

A new `coach_product` entry in `PAYMENT_KINDS`:
`{ metadataType: 'coach_product', label: 'MyVow service', statementSuffix: 'SERVICE', settlement: 'COUNSELOR' }`.

Nothing the coach wrote reaches Stripe. The line item, receipt and card
statement read "MyVow service", never the product title -- a title on a bank
statement is a disclosure. This matches the rule `coach_course` already
follows and is covered by the existing no-interpolation test on
`PAYMENT_KINDS`.

1. **Checkout** `/api/coach/products/[productId]/checkout` resolves the
   package, refuses when `payoutsEnabled` is false on the selling counselor
   (taking money that cannot be paid out is worse than refusing the sale),
   resolves the take rate through `activePlatformFeeBps` and FREEZES it on the
   order, then creates the session. The existing `requireContactDetails` gate
   applies, as it does on every other paid flow.
2. **Paid** the `coach_product` branch in `src/lib/stripe-checkout.ts` sets
   `PAID`, computes `dueAt` from the package's `deliveryDays`, and starts the
   refund hold. Idempotent via `updateMany` on a status precondition, so a
   redelivered webhook changes one row once.
3. **Delivery** coach marks DELIVERING then DELIVERED; buyer ACCEPTS, or an
   acceptance window lapses into ACCEPTED by cron.
4. **Payout** `/api/cron/coach-product-payouts` reuses the
   `runCoursePayouts` shape: after the hold, read Stripe's ACTUAL processor fee
   for the charge and transfer `gross - take - fee`, idempotently, never below
   zero. Refuses to pay while the processor fee is unknown.
5. **Refund** before transfer, a plain refund; after, the refund plus a
   transfer reversal.

`ProductView`'s "Book now" is repointed at the new checkout route, which is the
line that closes the current dead end.

## 6. My Bookings

New page `/coach/provider-dashboard/bookings`, seven sections, every counter
starting at a real zero.

1. **Gigs** -- three lanes: Just landed (`PAID`), Still delivering
   (`DELIVERING`, `DELIVERED`), Delivered (`ACCEPTED`), ordered by `dueAt`,
   with the actions that drive the state machine.
2. **Analytics: searches** -- impressions and the coach's average position in
   directory results, by hour, day, month, year.
3. **Gigs performance** -- order counts, rank within category and overall,
   what was clicked on the storefront, which buttons and links, and which
   pages were visited, most-visited first.
4. **Checkout** -- where buyers stopped, and success versus failure counts.
5. **Errors** -- pages requested on this coach's storefront that did not
   exist, including links a buyer followed and missed.
6. **Improvement** -- AI-suggested changes, generated from this coach's own
   captured numbers only.
7. **Boost Service** -- off until enabled in Settings.

### 6.1 Event capture

Nothing measures any of this today. One narrow append-only table, written from
the server only:

```
model CoachStorefrontEvent {
  id        String
  profileId String   // CoachProfile, onDelete: Cascade
  kind      CoachStorefrontEventKind
  /// Product, package, section or path the event concerns.
  targetKey String?  @db.VarChar(200)
  /// Directory result position for SEARCH_IMPRESSION, 1-based.
  position  Int?
  createdAt DateTime @default(now())

  @@index([profileId, kind, createdAt])
}

enum CoachStorefrontEventKind {
  SEARCH_IMPRESSION
  SEARCH_CLICK
  PROFILE_VIEW
  PRODUCT_VIEW
  SECTION_CLICK
  CHECKOUT_STARTED
  CHECKOUT_ABANDONED
  CHECKOUT_SUCCEEDED
  CHECKOUT_FAILED
  NOT_FOUND
}
```

Deliberately no viewer identity: no `userId`, no IP, no session id, no user
agent. A coach needs counts, not an audience list, and a per-viewer trail of
who browsed a marriage-counselling storefront is a privacy liability with no
product justification. Aggregation is therefore safe by construction rather
than by query discipline.

`NOT_FOUND` is written from the two storefront route handlers themselves --
`/meet-your-coach/[handle]` and `/meet-your-coach/[handle]/[productSlug]` --
on the path where the handle resolves but the requested child does not, with
the missing path in `targetKey`. A request whose handle itself does not resolve
belongs to no coach and so is recorded nowhere: there is no profile to
attribute it to.

Writes are best-effort and never block a render or a checkout: a failed insert
is logged and swallowed, exactly as `notify` already does.

Sections 2-5 read this table. With no rows, every figure is **0** and each
panel says what it measures and that collection has started -- not a sample
number, and not a blank. When rows arrive the same queries carry real values,
so a coach's history begins at the true zero.

Rank in section 3 is computed from `SEARCH_IMPRESSION`/`SEARCH_CLICK` within
category and overall. With no data every coach ties at zero, which is reported
as "not enough data to rank yet" rather than as a position.

### 6.2 Improvement (section 6)

An AI job, reusing the `CoachCourseAiJob` queue shape, that reads ONLY this
coach's own aggregates and returns concrete suggestions. It never sees another
coach's numbers, never names another coach, and is withheld entirely below a
minimum event count rather than inventing advice from nothing.

### 6.3 Boost (section 7)

Extends the existing spine rather than adding a second one:
`PromotionEntityType` gains `COACH_PROFILE`; `CoachProfile` gains
`boostedUntil DateTime?`; the `promotion_fee` handler in
`src/lib/stripe-checkout.ts` gains a `COACH_PROFILE` branch setting
`boostedUntil` from `feeTierFor(tier).boostDays`. `coach-directory.ts` reads
`boostedUntil > now()` in place of the current permanent `isFeatured` boolean,
so a boost expires on its own with no job. AI moderation applies, as for every
other promotion. A toggle in the coach's Settings opts in; with it off, the
section explains what boosting does and offers nothing.

## 7. Testing

- Pure and database-free, unit tested directly: `order-state.ts` (every legal
  edge and every illegal one), per-kind `settings` parsing, the section
  fallback order, take-rate and payout arithmetic including the never-below-
  zero floor.
- Integration: profile auto-creation on approval and its idempotency; the
  backfill; storefront PATCH ownership (another coach's profile is a 404, never
  a 403); checkout refusing `payoutsEnabled: false`; webhook idempotency on a
  redelivered `coach_product` event; the payout cron refusing to pay while the
  processor fee is null; `boostedUntil` expiry removing a coach from the
  featured set.
- Analytics: zero rows yields 0 everywhere and no crash; the suggestion job
  withholds below the floor.
- Every new integration suite needs `@jest-environment node`, the
  repoint-then-require pattern, and `export {}`. Run with `--runInBand` and
  `--testPathIgnorePatterns "/node_modules/" "\.claude"`.
- New models must be classified for residency per the Prisma migrate workflow,
  and migrations generated with `migrate diff --from-migrations` then deploy,
  stripping the pgvector `DROP INDEX` the diff emits.

## 8. Build order

1. Profile creation, backfill, storefront page, My Services empty-state link.
   This alone unblocks every coach.
2. Section model, `CoachProfileView` refactor with fallback, editor, theme.
3. Order model, state machine, payment kind, checkout, webhook, repoint
   "Book now".
4. Payout cron, refunds.
5. My Bookings section 1.
6. Event capture, then sections 2-5 reading zeros.
7. Suggestions (6) and Boost (7).

Steps 1 and 3 each deliver something usable on their own; nothing after step 1
is a prerequisite for a coach having a working storefront.
