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

**The marketplace is showing invented coaches.** Because no published
`CoachProfile` can exist, `getCoaches` and `getCoachByHandle` both fall back to
`SAMPLE_COACHES`, a hardcoded array in `src/lib/coach-directory.ts`. Every
coach, rating, price and session card on `/meet-your-coach` today is mock data
-- including the three session cards that look like a finished feature. Fixing
profile creation is what turns the marketplace real; until then no amount of
storefront work is visible to anyone.

**A coach product cannot be bought.** `ProductView`'s "Book now" points at
`/coach/checkout?productId=...&packageId=...`, and that page ignores both
parameters: it is a membership checkout that sells Covenant Stander / Miracle
Mirror through mock Payoneer and Flutterwave routes. No order record exists for
a `CoachProduct`, so there is nothing for a bookings page to read.

## 3. Scope and decisions

In scope: the storefront template builder (B), the gig pipeline (C), and the My
Bookings page with all seven sections. My Schedule is NOT changed.

Owner decisions, 2026-10-10 (items 4-7 from the second round):

1. **My Schedule stays calendar-only** -- appointments, availability, time off.
   All gig delivery lives on My Bookings, so the two pages never overlap.
2. **My Bookings ships all seven sections**, with counters that read **zero**
   rather than demo data, so a coach's numbers start from the real zero and
   grow. No invented or sample figures anywhere.
3. **ChatRestore is included in the coach membership** (slice A, already landed:
   `ROLE_PLAN_FLOOR` in `src/lib/plans.ts`).

4. **A coach product is listed in two places**: the general marketplace AND
   the coach's own storefront. One product record, two surfaces.
5. **Boost fees are set by an admin per placement** -- what it costs depends on
   where on MyVow's pages the listing appears. The hardcoded two-tier schedule
   is retired.
6. **The money rail mirrors `coach_course`, not full escrow** (resolves draft
   assumption A1). A `CoachProductOrder` row, a `coach_product` payment kind,
   the sale visible on the coach's dashboard, and the coach paid the gross less
   the payment-processor fee, the platform's admin fee, and tax. Product buyers
   therefore get no dispute-claim or two-party-completion protection; if that
   is ever wanted for high-value gigs, the alternative is adding
   `coachProductId`/`coachProductPackageId` to `EscrowTransaction`.
7. **A DRAFT `CoachProfile` is auto-created on admin approval** (resolves draft
   assumption A2), handle derived from their name, `isPublished: false`. The
   coach takes it from there and modifies the page however she wants. A one-off
   backfill gives every already-approved coach a DRAFT profile.

8. **Tax is sales tax/VAT added to the buyer's total**, not a deduction from the
   coach (resolves O1; see 5.3). Boost fees are charged on the content's
   POSITION in the app, with the admin setting them per placement (resolves O2;
   see 6.4) -- and that fee is a different number from the selling commission,
   which the admin also sets from the dashboard (6.3).

9. **Two price models, chosen by SALES CHANNEL rather than by what the thing
   is.** A coach's counselling time (a "gig") and anything bundled with it bills
   Model B on the marketplace. A digital product sold standalone bills Model A
   on the shop, after admin approval. The same course can therefore bill either
   way: inside a storefront bundle it is part of a gig (Model B); listed on its
   own it is retail (Model A). Full arithmetic in 5.5.
10. **Two commissions, both admin-set.** The shop's sell commission (percentage
    OR flat amount) and the marketplace gig rate (17%). Both get admin UI.
11. **Tax and the transaction fee are each charged ONCE**, not on both sides.
    The commission is charged on both sides. See 5.5.

12. **Terminology, fixed.** The *gig marketplace* is `/meet-your-coach`. A
    *coach storefront* is that coach's profile page on it,
    `/meet-your-coach/[handle]`. Everything on a storefront -- products AND
    session cards -- bills **Model B**. Only an individual product listed on
    `/shop` bills Model A.
13. **The storefront is a Fiverr-style gig page**, arranged and visually edited
    by the coach herself.
14. **My Services IS the visual editor.** The coach edits her storefront from
    `/coach/provider-dashboard/pricing` (labelled "My Services"), not from a
    separate page. This supersedes the `/coach/provider-dashboard/storefront`
    route an earlier draft of 4.1 proposed.
15. **`SESSIONS` is a section kind**, rendering session cards (name, duration
    or cadence, price), and **`CONTACT_CTA` is a chatbox** -- leave a message,
    or chat live when the coach is online. Coach online availability and
    time-to-respond are tracked, and later feed marketplace ranking. See 4.3
    and 4.4.
16. **Registration before contact is mandatory**, so the chatbox cannot become
    a spam surface: no guest path, no email-capture fallback. The storefront
    CTA reads "Chat with your coach before booking a session" -- chat comes
    BEFORE booking (4.4).
17. **A coach can send a custom gig inside the chat** -- a custom session, a
    bundle, or a link to one of her products -- during or after the
    conversation, the Fiverr custom-offer pattern. The chatbox is the enquiry
    box she closes clients through (4.5).

No open questions remain.

**Scope warning.** Decisions 9-11 add a fourth subsystem -- seller support in
the general shop -- to a spec that already carries three. The shop has no
concept of a seller at all today (see 5.5), so this is not a small addition.
It is therefore specified here only as the RULE and the data it needs, and
carved out as **Slice 23** with its own spec. Slice 22 stays: storefront
builder, gig pipeline on Model B, My Bookings. Slice 23 is: shop seller
support, add-to-shop approval, Model A arithmetic, and the two fee admin UIs.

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
- `/api/coach/storefront` (GET/PATCH) for the profile fields the coach owns:
  `displayName`, `title`, `about`, `avatar`, `coverImage`, `location`,
  `languages`, `specialties`, `startingRate`, `acceptingClients`, and publish.
- **The editor lives in My Services** (`/coach/provider-dashboard/pricing`),
  per decision 14 -- not a separate `/storefront` route, which an earlier draft
  of this section proposed. My Services becomes the one page where a coach
  builds her storefront: the section arranger (4.2), her products, her session
  cards (4.3), and her discount codes. Its current dead-end empty state is
  replaced by the editor itself, so there is nothing left to link to.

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
  SESSIONS      // CoachService cards: name, duration or cadence, price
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

The editor in My Services (`/coach/provider-dashboard/pricing`, decision 14)
lists sections with show/hide, reorder and per-section fields, plus a theme
picker and a "Preview" link to the live storefront. Reorder is a single PATCH of the whole ordered list, not
one request per move, so a half-applied drag cannot leave two sections sharing
a `sortOrder`.

### 4.3 SESSIONS: the session cards, and why they are not new

**These cards already render, and the owner's three examples are MOCK DATA.**
`CoachProfileView`'s Sessions sidebar already draws exactly the requested shape
-- name, duration, price, with a delivery-mode icon and a Book button. And the
three examples quoted by the owner:

    Initial consultation      60 min    $120
    Couples intensive         3 hours   $300
    Between-session support   Weekly    $45

are `SAMPLE_COACHES[0].services`, hardcoded in `src/lib/coach-directory.ts`.
They are on screen because `getCoaches` and `getCoachByHandle` fall back to
`SAMPLE_COACHES` whenever no published `CoachProfile` exists -- and none can
exist, because nothing creates one (section 2). So the whole marketplace is
currently showing invented coaches, and what looks like a built feature is a
placeholder.

**The real model is already there.** `CoachService` carries `title`,
`description`, `priceCents`, `currency`, `pricingModel`
(FIXED/SLIDING_SCALE/INTRO/PACKAGE/RETAINER), `durationMinutes`,
`deliveryMode`, `sortOrder`, `introPerClientLimit`, `packageSessionCount` --
and it is already wired to escrow, booking requests and retainers. A session
card is a `CoachService` row. Nothing new is modelled here.

Three real gaps between that model and the mock:

1. **No coach can create one.** `coachService.create` appears nowhere in
   `src/`, exactly as with `CoachProfile`. My Services gains the CRUD.
2. **The duration label cannot be reproduced.** `toListing` derives it as
   `durationMinutes ? "<n> min" : ''`, so the mock's "3 hours" would render as
   "180 min" and "Weekly" -- a RETAINER, which has no `durationMinutes` -- would
   render as an empty string. `CoachService` gains
   `durationLabel String?`: the coach's own words ("3 hours", "Weekly",
   "6 sessions"), falling back to the derived "<n> min" when unset. A label the
   coach writes is the only thing that can express a cadence as well as a
   length.
3. **BUG, fix on the way through.** `toListing` formats the price from
   `service.price` -- the Decimal column whose own schema comment says
   `@deprecated read priceCents instead`, kept only "for the dual-read window".
   `priceCents` is the non-null one (`@default(0)`). So a `CoachService`
   created with only `priceCents` set renders a blank or broken price on the
   public storefront. Since this slice is what first lets coaches create
   services, every real card would hit it. `toListing` is repointed at
   `priceCents`.

### 4.4 CONTACT_CTA: the chatbox, presence and response time

`CONTACT_CTA` is a chatbox, not a mailto button: a visitor leaves a message, or
chats live when the coach is online.

**What exists.** `Conversation`, `ConversationParticipant` and `Message` are
real and adequate -- `lastMessageAt`, per-participant `lastReadAt`, per-message
`readAt`, `MessageKind` for text/image/video/audio/voice, and `Block`
enforcement in `src/lib/social/block.ts`. The chatbox reuses all of it rather
than adding a second messaging system; the coach's existing
`/coach/provider-dashboard/messages` inbox is where the message lands.

**What does not exist: presence.** There is no `lastSeenAt`, no `isOnline`, no
heartbeat anywhere in the schema (the only `respondedAt` belongs to case
handoffs and is unrelated). So "chat directly if online" cannot be answered
today. Added:

```
model UserPresence {
  userId     String   @id   // User, onDelete: Cascade
  lastSeenAt DateTime
  @@index([lastSeenAt])
}
```

One row per user, upserted by a heartbeat from an open dashboard tab. "Online"
is `lastSeenAt` within a short window (`PRESENCE_WINDOW_SECONDS`, default 90)
rather than a stored boolean, so a browser that closes without saying goodbye
goes offline on its own and no cleanup job is needed. Deliberately a separate
table, not columns on `User`: `User` carries sealed PII under RLS, and a row
written on every heartbeat has no business sharing that table's contention or
its policies.

**What does not exist: response time.** Added to `Conversation`, since
time-to-first-reply is a property of the thread:

```
firstInboundAt DateTime?   // first message from the non-coach party
firstReplyAt   DateTime?   // coach's first message after it
```

Both write-once (set only when null), so a long thread measures the first
reply and not the most recent one. A coach's response time is the median over
her threads -- median, not mean, because one holiday absence should not define
a year of service. It is surfaced on the storefront only once she has enough
threads to be meaningful, and withheld rather than estimated below that floor.

**Ranking: recorded now, used later.** Directory order today is
`isFeatured desc, ratingAverage desc` in `getCoaches`. Presence and response
time are RECORDED by this slice and do NOT yet change that order. Ranking on a
metric before it has data would rank every coach identically while looking
authoritative -- the same reason My Bookings ships honest zeros (decision 2).
The ranking formula that consumes them is **Slice 24**, after the numbers exist.

**Who may message -- owner-confirmed 2026-10-10: registration is mandatory.**
Anyone clicking the chatbox must register (or sign in) BEFORE they can contact
a coach. There is deliberately no guest-message path and no email-capture
fallback: the chatbox must not become a spam surface. This is reinforced by
three structural reasons -- `Conversation` requires a `User` participant, a
guest thread could not be blocked under `Block`, and an unauthenticated inbox
on a marriage-counselling profile is a safety surface with no compensating
benefit.

Clicking the CTA while signed out opens registration with a return-to
parameter, so the visitor lands back on the coach's storefront with the
chatbox open rather than being dropped on a dashboard.

**The CTA copy is "Chat with your coach before booking a session."** The chat
is positioned ahead of booking on purpose: it is the enquiry step through which
a coach closes a client, not an afterthought beside a Book button.

### 4.5 Custom offers: closing the client inside the chat

Owner-confirmed 2026-10-10. The chatbox is an enquiry box a coach closes
business through, the Fiverr custom-offer pattern. During or after a chat, a
coach can compose an offer and send it into the thread. Three kinds:

- **CUSTOM_SESSION** -- a one-off session priced for this client: title,
  duration label, price.
- **BUNDLE** -- several things together at one price (e.g. three sessions plus
  a workbook).
- **PRODUCT_LINK** -- points at something already listed, optionally at a
  different price, so a coach can discount her own product in conversation.

**AMENDED 2026-10-12 (owner-confirmed): extend `ServiceQuote`, do not add a
new model.** This section originally specified a new `CoachOffer`. Writing the
plan surfaced that `ServiceQuote` already exists and already is most of it:
`title`, `description`, `amountCents`, `currency`, `expiresAt`, an enforced
expiry verdict, `QuoteStatus` (SENT / ACCEPTED / WITHDRAWN / EXPIRED -- the
same four), `acceptedEscrowId`, a working send route
(`POST /api/counselor/quotes`) and a working accept route
(`POST /api/counseling/quotes/[quoteId]/accept`). It also carries
`includedDeliverables`, `exclusions` and a `contentHash` -- a scope agreement
hashed at send so what was promised cannot be rewritten afterwards -- which the
original CoachOffer design did not have at all.

Building a second bespoke-pricing table beside it would mean two expiry
semantics, two escrow wirings and two acceptance paths, on a platform whose own
5.5 already flags "two Model B rails" as a thing a future reader trips over.

`ServiceQuote` gains only what the in-chat pattern needs:

```
conversationId String?        // the thread the offer was sent into; null for
                              // a quote sent outside a chat, as today
kind           QuoteKind      @default(CUSTOM_SESSION)
durationLabel  String?        // "90 minutes", "3 sessions over a month"
deliveryDays   Int?
```

and `QuoteStatus` gains `DECLINED`, which it lacks -- today a client can only
let a quote lapse.

```
enum QuoteKind { CUSTOM_SESSION  BUNDLE  PRODUCT_LINK }
```

**`PRODUCT_LINK` is accepted into the enum but REFUSED by the API until Slice
22c.** Its acceptance is specified to go down the ordinary product checkout
(5.1-5.2), which does not exist yet. A coach must not be able to send an offer
a buyer cannot accept -- that is the dead-end class this work exists to remove
-- so the compose API rejects it with a message saying so, exactly as the
session form refuses SLIDING_SCALE and PACKAGE for want of fields it does not
collect.

**Keying.** `ServiceQuote` is keyed on `Counselor` and on the client's
pseudonymous `subjectId`, not on `CoachProfile` and a `User` id. That is a
feature rather than friction: `payoutsEnabled` also lives on `Counselor`, so a
coach with no registry row cannot be paid at all, and keying offers there puts
the "can this coach actually be paid?" precondition in the model instead of
leaving it to a runtime check that someone can forget.

**The clinical gate is mandatory, owner-confirmed 2026-10-12.** Accepting an
offer MUST call `requireClinicalGates` before any escrow exists, exactly as the
existing quote-acceptance route does. That route's own comment states the
reasoning: a quote is a price, not a different kind of engagement, so accepting
one from a clinical therapist starts the same covered-entity relationship a
booking does and owes the same notice under 45 CFR 164.520(c)(2)(i) and the
same signed business associate agreement. A custom offer sent in a chat is the
same thing. Pastoral coaches pass straight through. Extending `ServiceQuote`
inherits this gate by construction rather than by memory, which is the main
reason the amendment was taken.

`MessageKind` gains `OFFER` and `Message` gains `offerId`, so an offer appears
in the thread in sequence with the conversation that produced it rather than in
a separate list. Unlike `attachmentMediaId` -- which the schema deliberately
leaves un-FK'd -- `offerId` IS a real relation: an offer is a commerce object,
and a message pointing at a deleted offer would be a priced promise with
nothing behind it.

**Expiry is lazy.** An offer past `expiresAt` reads as `EXPIRED` without a job
having run, the same approach as `boostedUntil` and `UserPresence`. Nothing
schedules a sweep.

**Acceptance is Model B, through escrow.** A `CUSTOM_SESSION` or `BUNDLE`
acceptance creates a `CoachService` row and books it through the existing
escrow rail -- which already carries `scopeAgreements`, `DisputeClaim`,
two-party completion and auto-release. Bespoke work is exactly where
expectations are least defined and a dispute path matters most, so a custom
offer gets the strongest rail the platform has rather than the simpler
course-style one. `CoachService` gains `isListed Boolean @default(true)`; an
offer-created service is `isListed: false`, so a one-client price never appears
on the public storefront. A `PRODUCT_LINK` acceptance goes down the ordinary
product checkout (5.1-5.2) at the offer's price.

**Known duplication, stated rather than hidden.** The platform now has two
Model B money rails: escrow (sessions, bundles, custom offers) and the
course-style `CoachProductOrder` (listed products, 5.1). Both compute the same
arithmetic -- price less the 17% take less the processor fee -- but through
different tables. That is a deliberate consequence of the owner's earlier
choice to mirror `coach_course` for listed products rather than migrate them
into escrow. It is not a defect, but it is a thing a future reader will trip
over, and unifying them is a candidate slice of its own.

**Two guards this needs, because offers are the classic abuse vector.**

1. **No off-platform payment.** An offer is priced in-platform and charged
   in-platform; the platform take applies identically whether a client arrives
   through a listing or through a chat. An offer whose text solicits payment
   outside MyVow is exactly what a custom-offer box invites, so offer `title`
   and `description` are screened by the moderation agent on the advisory
   pattern of `moderatePromotionRequest` -- flagged for an admin, never
   silently auto-removed. Private 1:1 message bodies are NOT screened: a
   counselling conversation is not forum content, and this slice does not start
   reading it.
2. **Only the coach may offer, only the recipient may accept.** The coach side
   is scoped to her own `CoachProfile`; acceptance is scoped to
   `buyerUserId`. Another user's offer id is a 404, never a 403, matching the
   fail-closed rule the product repository already follows.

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

### 5.3 What the coach is paid on a gig (Model B)

The coach receives the gross less three deductions, in this order, and the
order matters because each is computed on a different base:

1. **Payment** -- the processor's actual fee for this charge, read from
   Stripe's balance transaction, never estimated. The payout refuses to run
   while it is unknown.
2. **Admin** -- MyVow's platform take, `platformFeeBps` frozen on the order at
   checkout (17% per the 2026-09 product decisions, resolved through
   `activePlatformFeeBps` so a coach override still applies).
3. **Tax** -- not a deduction from the coach at all; see O1 below and 6.3.

The payout never goes below zero.

**O1 (RESOLVED -- see the decision below).** "Tax" had two incompatible readings and
the codebase currently implements neither: the shop checkout hardcodes
`tax: 0`, and the only mention of tax in the money code is Stripe's own fee
tax folded into `PROCESSOR_FEE_TYPES`.

- **Reading A -- sales tax / VAT on the buyer.** Stripe Tax computes it and
  ADDS it to what the buyer pays; MyVow remits it. This does not reduce the
  coach's payout at all, because it was never the coach's money. Low
  compliance burden, and it is what "transaction fees" normally means.
- **Reading B -- withholding from the coach's earnings.** MyVow deducts tax
  from what the coach is owed and remits it on her behalf. This contradicts a
  deliberate existing architecture decision: the `Counselor` model states that
  Stripe Connect Express "holds the counselor's banking details and KYC and
  files their 1099s; MyVow never sees any of it, because counselor banking data
  is a liability we have no reason to hold." Withholding would require W-9/
  W-8BEN collection, nexus determination, per-jurisdiction rates and filing --
  a compliance programme, not a slice.

**RESOLVED 2026-10-10: Reading A.** Tax is computed by Stripe Tax and ADDED to
the buyer's total; MyVow remits it. It does not reduce the coach's payout,
because it was never the coach's money. The coach's own income tax remains hers
to file against the 1099 Stripe Connect already issues, which keeps the
existing "Stripe holds the KYC" decision intact.

So the coach's payout is `gross - processor fee - platform take`, and tax sits
outside that subtraction entirely. Section 3's wording "less payment, admin and
tax" is therefore accurate about what the BUYER pays and what MyVow forwards,
not about three deductions from the coach -- the spec says so here because that
is exactly the kind of sentence a later reader would implement as a third
deduction.

### 5.4 The general marketplace

A `CoachProduct` is listed on two surfaces from one record (decision 4).

What already exists: `/learn` is the public marketplace for coach COURSES
(`listPublicCourses`), and `/shop` is the ministry shop over the separate
`Product` model, whose category filter already lists "Courses". A
`CoachProduct` has no general listing at all -- only
`/meet-your-coach/[handle]` and its client-dashboard mirror.

**CORRECTED 2026-10-10.** An earlier draft of this section invented a new
`/services` page. The owner has since named the surfaces directly, and they
already exist:

- **`/meet-your-coach` IS the gig marketplace.** Counselling time and bundles
  are discovered and bought there, Model B. This slice adds a product-level
  view to it -- today it lists coaches, and a buyer can only reach a product
  through a specific coach's page -- so gigs are searchable and filterable
  across coaches. No new route.
- **`/shop` is where standalone digital products go**, Model A, after admin
  approval (Slice 23).
- **`/learn`** keeps listing courses; a course listed there standalone is the
  thing that gets approved onto the shop and billed Model A.

`/meet-your-coach` is the surface `SEARCH_IMPRESSION` and `SEARCH_CLICK` (6.1)
are recorded against, so section 2's position data has somewhere to come from.
It reuses the existing published-product query rather than a new read model.

The earlier reasoning for keeping coach products OUT of `/shop` -- that one
cart cannot hold both platform-settled and seller-settled lines -- was correct
as far as it went, but the owner's answer is to make the shop able to express
both. That is exactly the per-line settlement work in 5.5, and it is why
Slice 23 exists rather than this being a small addition.

### 5.5 The two price models, and which channel picks which

Owner-confirmed 2026-10-10. The discriminator is the CHANNEL, not the artifact:

| Sold as | Channel | Model | Approval |
|---|---|---|---|
| Counselling time (a gig) | `/meet-your-coach` | B | none |
| A bundle that includes a course alongside counselling | storefront | **B** -- the bundle is a gig | none |
| A digital course or product on its own | `/shop` | **A** | admin approves before listing |

So one course bills either way depending on how it is sold: inside a coach's
service bundle it is part of a counselling engagement (Model B); listed on its
own it is retail (Model A). This is a deliberate rule, not an inconsistency,
and it is the reason `coach_course`'s existing Model B path does NOT have to be
migrated -- see the conflict note at the end of this section.

**Model B (gigs and bundles) -- already how the platform works.**

```
buyer pays    = price + tax
coach receives = price - gigCommission - processorFee
```

`gigCommission` is 17% (admin-settable, `PlatformFeeSetting`, with the existing
per-coach override). This is exactly what `coach_course` and the escrow ledger
already implement: "the platform's take plus the processor fee come out of the
coach's share."

**Model A (standalone digital products on the shop).**

```
buyer pays      = price + buyerFee + tax + processorFee
seller receives = price - sellerCommission
MyVow retains   = buyerFee + sellerCommission
```

Both `buyerFee` and `sellerCommission` are admin-set and may each be a
PERCENTAGE or a FLAT AMOUNT. The commission is charged on both sides, which is
an ordinary marketplace arrangement (a guest fee and a host fee). Tax and the
processor fee are each charged ONCE: tax is computed by Stripe Tax and remitted
in full, and the processor fee appears once, on the buyer's side, at Stripe's
actual settled cost.

Charging tax or the processor fee on BOTH sides was considered and rejected
2026-10-10: collecting $0.40 of "tax" to remit $0.20, or showing a "transaction
fee" of $3.50 against roughly $1.02 of real cost, puts platform margin under a
label that claims to be a pass-through cost. The commission carries no such
expectation, so the same total take is reached by setting the two commission
rates -- and because both are admin-set, any effective take is reachable
without mislabelling anything.

The seller here is not only a coach: staff, ambassadors and admins list on the
shop too, so seller support is a shop-level concept, not a coach one.

**What exists, and the one real conflict.**

- `Product` has NO seller. No `sellerId`, no owner column; its `proceedsTo` is
  `"general" | "building" | "programs"`, meaning proceeds go to the NGO. The
  shop today cannot express "pay this person".
- `OrderItem` carries `quantity`, `unitPrice`, `totalPrice` and nothing else:
  no commission, no payout, no settlement target. Since one cart can mix
  ministry goods (settle to the PLATFORM) with seller goods (settle to the
  SELLER), commission and payout have to live PER LINE, not per order.
- `/api/checkout/route.ts` computes `tax: 0, shipping: 0, total: subtotal`.
  None of Model A's four components exist; they are absent rather than wrong.
- **The conflict that decision 9 resolves:** `coach_course` implements Model B,
  and a course is a digital product. Without the channel rule, the same course
  would pay the coach differently depending on which page the buyer used.
  Because a bundled course stays Model B and only a STANDALONE listing is
  Model A, the existing Slice 11 payout path and its tests are untouched -- the
  standalone listing is a new sales path, not a migration of the old one.

All of the above is Slice 23. Slice 22 implements Model B only, which is the
model its gig pipeline (5.1-5.2) already assumes.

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

### 6.3 Three admin-set fees, and they are not the same number

Owner clarification 2026-10-10: the boost fee, the gig commission and the shop
sell commission are three separate numbers, all set by an admin from the
dashboard. Writing them down side by side because they are easy to conflate --
each is "the admin fee" to someone -- and they are charged to different people
at different moments.

The shop sell commission (Model A, percentage or flat, charged to both buyer
and seller) belongs to Slice 23 and is listed here only so the three are not
confused with one another.

| | Boost fee | Selling commission |
|---|---|---|
| What it buys | Position on MyVow's pages | The right to sell on MyVow |
| Charged to | The coach, up front | The coach, deducted at payout |
| Charged when | Once per boost period | Once per sale |
| Priced by | `BoostPricing(entityType, placement)` | `PlatformFeeSetting.feeBps`, with `Counselor.platformFeeBpsOverride` |
| Frozen onto | The `PromotionRequest` at checkout | `CoachProductOrder.platformFeeBps` at checkout |
| Admin UI | `/admin/boost-pricing` -- a mockup, rewritten by this slice | `/admin/platform-fee` -- read-only, gains a form in this slice |

A third column, the shop sell commission, is priced by a new admin-set rate
supporting a percentage OR a flat amount, charged per `OrderItem` to both the
buyer and the seller. It has no model yet -- `PlatformFeeSetting` is bps-only
and cannot express a flat amount -- so it is specified in Slice 23.

**The selling commission is already modelled correctly and is already
admin-writable -- but no admin can actually change it.**
`POST /api/admin/platform-fee` exists, is ADMIN/SUPER_ADMIN gated, validates
with zod, caps at 5000 bps ("a platform fee above 50% is far more likely to be
a typo than an intention"), and changes the rate by retiring the current
version and inserting a new one inside one transaction, recording
`changedByUserId` -- so "what was our rate in March, and who changed it" has an
answer and rates already frozen onto past orders are untouched. The page at
`/admin/platform-fee`, however, renders only the current rate and the history
table: there is no form, so the one correct way to change the commission is
unreachable from the dashboard.

This slice adds that form. It does NOT touch the versioning behaviour, which is
right as it stands, and it does not introduce a second commission rate per
surface: one platform rate plus the existing per-coach override covers both the
coach's own storefront and the general marketplace. If selling through the
marketplace should ever cost a coach more than selling through her own
storefront, that is a new rate dimension and a separate decision -- flagged
here rather than guessed at.

### 6.4 Boost (section 7): admin-priced per placement

Owner decision 5: an admin sets the fee according to where on MyVow's pages
the listing appears.

**What is there now, and why it has to be consolidated first.** Boost exists
TWICE, and neither half is usable as it stands:

- **Rail 1 -- `BoostPricing`.** The model exists (`entityType @unique`,
  `price`, `durationDays`), and `/api/admin/boost-pricing` (GET/POST) and
  `/api/boost/payment` read it. But `/admin/boost-pricing/page.tsx` is a dead
  mockup: a hardcoded `CONTENT_TYPES` array (which already lists
  `COACH_PROFILE` at $100/30 days), `defaultValue` inputs, and a Save button
  with no handler in a server component. It reads nothing from the table and
  writes nothing to it, so every price an admin sees there is fiction.
- **Rail 2 -- `PromotionRequest` + `promotion_fee`.** Fully wired through
  Stripe with AI moderation, but its amounts come from the hardcoded
  `PROMOTION_FEE_TIERS` ($25/7d, $75/30d) -- whose own header comment already
  flags this as an unresolved owner question and names
  "BoostPricing-style admin config" as the fix. This decision is that fix.

**Defect to fix on the way through, not to build on.** In
`/api/boost/payment`, `paymentMethod: 'CARD'` takes no money: it runs
`console.log('[Payoneer Simulation] Successfully charged ...')` and then grants
the boost. Any caller can obtain a paid placement for free. The CARD branch is
removed and that route is restricted to the WALLET rail it actually implements;
card payment goes through the Stripe `promotion_fee` rail, which is real.

**The model.** `BoostPricing` gains a placement dimension, and its uniqueness
moves from `entityType` alone to the pair:

```
model BoostPricing {
  entityType   String
  placement    BoostPlacement
  priceCents   Int            // was Decimal `price`; minor units, as everywhere else
  durationDays Int
  isActive     Boolean @default(true)
  @@unique([entityType, placement])
}
```

`priceCents` replaces the `Decimal price`: every other money column on this
platform is integer minor units, and a decimal-to-float-to-cents round trip is
the exact hazard `CoachService.priceCents` was introduced to remove.

`BoostPlacement` is an enum rather than free text so a placement cannot be
invented at the call site and so the directory can only sort by positions that
exist. Its members are the OPEN item O2 below.

**Wiring.** `PromotionEntityType` gains `COACH_PROFILE`; `CoachProfile` gains
`boostedUntil DateTime?` and `boostPlacement BoostPlacement?`;
`feeTierFor`/`PROMOTION_FEE_TIERS` is deleted and the `promotion_fee` handler
reads `BoostPricing` for the requested `(entityType, placement)` instead,
refusing when no active row exists -- the same shape `/api/boost/payment`
already uses, so one table now prices both rails. `coach-directory.ts` reads
`boostedUntil > now()` and orders by placement, replacing the permanent
`isFeatured` boolean, so a boost expires on its own with no job. The amount
charged is frozen onto the `PromotionRequest` at checkout, so an admin's later
price change never rewrites what a past boost cost -- the rule
`PlatformFeeSetting` already follows for the platform take.

The admin page is rewritten against its existing API: one row per
`(entityType, placement)`, reading real values and saving them.

AI moderation applies, as for every other promotion. A toggle in the coach's
Settings opts in; with it off, section 7 explains what boosting does and offers
nothing.

**RESOLVED 2026-10-10.** The fee is charged on the POSITION the content holds
in the app, and an admin sets it. `BoostPlacement` members:

```
enum BoostPlacement {
  DIRECTORY_TOP        // top of /meet-your-coach
  CATEGORY_TOP         // top of one specialty's results
  SEARCH_RESULTS_TOP   // top of keyword search results
  HOMEPAGE_FEATURED    // a slot on the MyVow homepage
}
```

Each is priced per `entityType`, so a boosted coach profile and a boosted event
in the same position can cost different amounts. Adding a placement later is an
enum migration plus a `BoostPricing` row, not a redesign.

Ordering within a placement is by `boostedUntil` descending (most recently
bought first) and never by amount paid: an auction is a different product, and
pricing position by bid would make the admin-set fee meaningless.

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
- Sessions: `toListing` formats from `priceCents` (a service with a null
  deprecated `price` and a set `priceCents` renders the right money -- the
  regression guard for the bug in 4.3); `durationLabel` wins over the derived
  "<n> min" and a RETAINER with no `durationMinutes` still renders a label.
- Presence: a user is online inside the window and offline once it lapses, with
  no job having run; a missing `UserPresence` row reads as offline rather than
  throwing.
- Response time: `firstInboundAt`/`firstReplyAt` are write-once (a second
  inbound or a second coach reply does not move them); the median is withheld
  below the thread floor rather than estimated; `getCoaches` ordering is
  UNCHANGED by presence and response time in this slice.
- Messaging: a signed-out visitor cannot create a conversation at all (the
  mandatory-registration guard, asserted at the API, not only hidden in the
  UI); registration returns them to the coach's storefront; a blocked pair
  cannot open a storefront chat.
- Offers: only the owning coach may send and only `buyerUserId` may accept
  (another user's offer id is a 404); an offer past `expiresAt` reads EXPIRED
  with no job run; acceptance is idempotent and a second accept does not create
  a second service or escrow; a WITHDRAWN or DECLINED offer cannot be accepted;
  an offer-created `CoachService` has `isListed: false` and does NOT appear in
  `getCoachByHandle`'s services; the platform take on an offer equals the take
  on the same price sold from a listing.
- Fees: the platform-fee form retires the old version and inserts a new one
  rather than editing (and a rate already frozen onto an order is unchanged by
  a later change); a boost refuses when no active `BoostPricing` row exists for
  the requested `(entityType, placement)`; the amount charged is frozen onto
  the `PromotionRequest`; `paymentMethod: 'CARD'` on `/api/boost/payment`
  grants nothing.
- Tax: a checkout adds tax to the buyer's total and the coach's payout is
  unchanged by it -- the regression guard against a later reader implementing
  tax as a third deduction from the coach.
- Every new integration suite needs `@jest-environment node`, the
  repoint-then-require pattern, and `export {}`. Run with `--runInBand` and
  `--testPathIgnorePatterns "/node_modules/" "\.claude"`.
- New models must be classified for residency per the Prisma migrate workflow,
  and migrations generated with `migrate diff --from-migrations` then deploy,
  stripping the pgvector `DROP INDEX` the diff emits.

## 8. Build order

1. Profile creation, backfill, storefront page, My Services empty-state link.
   This alone unblocks every coach.
2. Section model, `CoachProfileView` refactor with fallback, the My Services
   editor, theme. Replaces the sample-data fallback with real published
   profiles.
2a. `SESSIONS`: `CoachService` CRUD in My Services, `durationLabel`, and the
   `priceCents` fix in `toListing` (4.3).
2b. `CONTACT_CTA`: the chatbox over the existing `Conversation`/`Message`,
   mandatory registration, `UserPresence` heartbeat, and response-time
   recording (4.4). Ranking stays unchanged; that is Slice 24.
2c. In-chat offers on the EXTENDED `ServiceQuote` (see 4.5): compose, send,
   withdraw, decline, accept; `MessageKind.OFFER`;
   `CoachService.isListed`; escrow on acceptance; moderation screening of offer
   text (4.5).
3. Order model, state machine, payment kind, checkout, webhook, repoint
   "Book now".
4. Payout cron, refunds.
5. My Bookings section 1.
6. Event capture, then sections 2-5 reading zeros.
7. Suggestions (6).
8. The `/admin/platform-fee` form, so the gig commission is settable from the
   dashboard (6.3).
9. Boost: consolidate the two rails onto `BoostPricing` (placement dimension,
   `priceCents`, the dead admin page rewritten, the free-boost CARD branch
   removed, `PROMOTION_FEE_TIERS` deleted), THEN add `COACH_PROFILE`. The
   consolidation comes first deliberately: adding a sixth entity type to two
   contradictory half-built rails would double the problem rather than ship a
   feature.

Steps 1 and 3 each deliver something usable on their own; nothing after step 1
is a prerequisite for a coach having a working storefront.

**Slice 23, separately specified** (decisions 9-11, sections 5.5 and 6.3): a
seller column on `Product`, per-line commission and payout on `OrderItem` so
one cart can settle some lines to the platform and others to a seller, the
"add to shop" flow with admin approval, automatic display of an approved
digital product on its owner's storefront with the buy button handing off to
`/shop` for payment, Model A arithmetic, Stripe Tax, and the admin UI for the
shop sell commission (percentage or flat amount).

**Slice 24, separately specified** (4.4): the marketplace ranking formula,
consuming the presence and response-time metrics Slice 22 records, once they
have enough data to rank on.

Slice 22 does not depend on Slice 23 or Slice 24 and does not block either. Slice 22 bills
Model B only, which is what its gig pipeline already assumes and what the
platform already implements.
