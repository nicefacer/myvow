# Slice 23 - Bookings, Boosting, Notifications, and the Coach Content Pages

**Date:** 2026-10-13
**Read first:** `2026-09-24-roadmap-and-handoff.md` (the nine global rules) and
`2026-10-10-slice-22-coach-storefront-and-gigs-design.md` (the storefront this slice finishes).

## The brief

Six things the owner asked for, in one slice because they share a spine:

1. An admin **Bookings** page: a log book of every booking on the platform, with fine-grained
   analytics.
2. An admin **Boosting** page: admin creates and manages the boost catalogue (page, post,
   article, profile, group, event, program, boost services). The prices set here are what
   coaches and members see, and boosting is reachable from every user's settings page.
3. A **notification and alert system** covering every role: bookings, messages, forum posts,
   store activity -- anything a coach needs to know about her store.
4. `/oversight/groups` moved **inside** the dashboards instead of hanging outside them.
5. Coach **Programs**, **Events** and **Shop** pages that actually work: see what is on the
   public page, create, view, post, and go live after admin approval.
6. Coach **Settings -> Set your store**, replacing the Events card, pulling the whole
   storefront together in one place.

The owner also stated the invariant the whole slice is built around: *each page in the coach
dashboard must share data with the others*. My Bookings and My Schedule are one dataset seen
twice, not two features.

## The coach's workflow, as the owner stated it

> register -> set up things on the settings page -> set up store on My Services -> set up My
> Forum -> receive booking -> deliver booking task -> receive testimonial -> earn money

Every step of that chain already exists in the repo except the joins between them. This slice
is mostly joinery, and the notification system is what makes the chain legible to the coach
while she is walking it.

## What is already here (and must not be rebuilt)

Reviewing before designing changed this plan substantially. The findings that matter:

**Bookings.** `BookingRequest` (PENDING/CONFIRMED/DECLINED/WITHDRAWN) converts into
`CoachAppointment` in `src/lib/coach/booking.ts`, under the same per-coach advisory lock
(`coach-schedule:<coachUserId>`) as the coach's own schedule writes. `CoachAvailability` and
`CoachTimeOff` constrain the open slots. The coach schedule page already renders pending
requests and confirms them.

So the data model for "My Bookings shares data with My Schedule" is **already correct**, and
this slice must not fork it. What is missing is a coach-facing Bookings view over that same
data, and any admin view of bookings at all.

**Boosting exists twice, and neither half is finished.**

- `BoostPricing` + `/api/boost/payment` + `boostedUntil` on BlogPost / Event / Product /
  Program / Group. The payment route is written and **nothing in the product calls it**.
  `/admin/boost-pricing` is a static mockup: its number inputs are `defaultValue`, its Save
  button has no handler, and the `/api/admin/boost-pricing` route it should be posting to
  exists and is unused.
- `PromotionRequest` (PENDING -> APPROVED -> PAID -> LIVE, with `feeTier` and an AI moderation
  flag) is the reviewed approve-then-pay spine, wired to `/admin/promotions`.

These are not duplicates; they are two halves of one flow. Promotion is *admission to the
directory* (reviewed, because a listing is editorial). Boost is *placement within it* (paid,
unreviewed, time-boxed). The Boosting page manages the second and reads the first.

**Notifications.** `notify()` in `src/lib/notifications/notify.ts` is good: in-app row first
and always, then email and web push, each in its own try/catch, resolved against
`NotificationPreference` with `DEFAULT_PREFS` as the fallback, and it never throws into its
caller. The gaps are coverage, not design:

- Seven categories, and **none of them is bookings**. `booking.ts` sends booking alerts as
  `category: 'group'`, which is why a coach cannot turn off group email without also losing
  booking email.
- Five call sites still write `prisma.notification.create` directly, so those events never
  reach email or push however the person set their preferences.
- There is a bell in the public site header and **none in the coach, admin, client, staff or
  ambassador dashboards** -- the five places where the people who need alerts actually work.

**The coach content pages are stubs.** `programs/page.tsx`, `events/page.tsx`,
`shop/page.tsx` and `blog/page.tsx` are the same 26 lines: one shared `AICreator` that fakes
a model with `setTimeout`, and a toast that says "has been sent to admin for approval" when
nothing was sent anywhere. That toast is the part to take seriously -- it is not an unfinished
feature, it is a false statement to the coach, and it is the reason these pages rank above
the nicer-to-have items in this slice.

**The storefront is the strong part.** `CoachStorefrontSection` with ten section kinds, four
themes, `resolveLayout()` with its always-visible rule and canonical fallback, and a
409-line `StorefrontEditor`. It is mounted on My Services (`/pricing`), not on settings.

**`/oversight/groups` is outside the dashboards on purpose.** It is linked from the coach
sidebar *and* the ambassador sidebar, and `OVERSIGHT_ROLES` admits VOLUNTEER, COACH, ADMIN and
SUPER_ADMIN. One page outside four layouts was the cheap answer to "four roles, one table".

## Four problems the brief implies but does not mention

**1. `Product` has no seller.** The owner's clarification is that `/shop` ("MyVow Shopping")
is a community digital marketplace where approved users sell their digital products. The
`Product` model has no `sellerUserId`, so there is nothing to aggregate by and nothing to
attribute earnings to. Decision: add seller fields to `Product` rather than build a second
product model. One shop, one cart, one `Order`/`OrderItem` pipeline, one admin Orders queue --
a parallel model would need its own copy of all four.

**2. The public `/programs` page is a hardcoded array of four programs.** It does not read
`ProgramListing`, though `/api/programs` serves exactly that. So "the coach's program is
listed on /programs after approval" is false today no matter what the coach dashboard does,
and wiring that page is in scope.

**3. There is no newsletter model anywhere in the schema.** Newsletters are deferred (owner's
decision); the Boosting catalogue covers the eight entity types that exist.

**4. Bookings are a privacy surface.** A booking names a coach, a client, a service and a
time. The repo's standing rules -- `getIdentity` for sealed PII, never a direct `User` read
for names, `suppressSmallCells` with `MIN_COHORT_SIZE = 11` on anything aggregate -- apply
here, and the owner confirmed the posture: **row-level log in `displayName` only, analytics
through suppression**. The admin Bookings page is an operations tool, not a disclosure
surface. `listCoachBookingRequests` already models the right instinct by selecting only
`displayName` and the service title.

## Design

### Notifications: a per-role catalogue over the existing notifier

`notify()` does not change. What changes is what can be said through it.

Categories go from seven to fifteen. The eight added are `bookings`, `schedule`, `store`,
`earnings`, `forum`, `testimonials`, `moderation` and `support`. Each gets a row in
`DEFAULT_PREFS`, and the defaults encode a judgement: money and commitments default email on
(`bookings`, `earnings`, `billing`, `store`, `moderation`, `support`), ambient social activity
defaults email off (`forum`, `testimonials`, `community`, `friends`, `chat`). Push stays off
everywhere until a device is subscribed, which is the existing rule and the right one.

A category is not the same thing as an *event*. So alongside the categories there is an event
catalogue: a flat registry of every alert the platform can raise, each naming its category,
the roles that can receive it, and where it deep-links. The registry is a pure module with no
database import, which is what makes "does every role have a sensible alert set?" a unit test
instead of an opinion. It is also the thing the owner asked for -- "a detailed notification and
alert system for all the roles on this platform" is a catalogue, not a mechanism, and the
mechanism was already built.

The five direct `prisma.notification.create` call sites move onto `notify()`. This is a
behaviour change and a deliberate one: those events start honouring email and push
preferences, which is what the person asked for when they set them.

One `NotificationBell` component, mounted in all five dashboard layouts, following the
`AccountSettings` precedent (one component, every role, identical behaviour). It polls the
existing `/api/notifications` route; the route already returns `unreadCount`, so no new
endpoint is needed for the badge.

### Bookings: one dataset, three views

The data stays where it is. Three readers over it:

- **Coach "My Bookings"** -- a new nav item reading the same `listCoachBookingRequests` the
  schedule page uses, plus appointments. Shares the dataset with My Schedule by construction,
  which is the owner's invariant satisfied by not duplicating rather than by syncing.
- **Admin Bookings log book** -- every booking, filterable by status, coach, service and date
  window, `displayName` only.
- **Admin bookings analytics** -- the fine-grained part, in a new
  `src/lib/analytics/bookings.ts` written in the style of `analytics/queries.ts`: a fixed
  registry of reviewed aggregates, no free-text query surface, every bucket through
  `suppressSmallCells`. Confirmation rate, decline rate, time-to-confirm, lead time, no-show
  and completion rate, bookings by weekday and hour, by service, by coach.

Suppression is why the analytics are trustworthy rather than just numerous. A platform with
three coaches has a "bookings by coach" chart that is three people's calendars with a
`count()` around it, and the complementary-suppression pass in `suppression.ts` already knows
that withholding one cell while its siblings and the total remain lets the withheld value be
recovered by subtraction.

### Boosting: a catalogue admins edit, a purchase flow users reach from settings

`BoostPricing` gains the entity types the brief names and a shape an admin can actually
manage: a label, whether it is active, sort order, and a description shown to the buyer. The
existing `entityType` unique constraint stays, so there is still exactly one price per type.

The admin Boosting page replaces the mockup with a real editor posting to the existing
`/api/admin/boost-pricing` route, which is extended to handle the new fields and to validate
rather than trust its body.

A `BoostPurchase` record is added. Today a boost writes `boostedUntil` onto the entity and a
ledger row, and nothing connects the two -- so no one can answer "what was boosted, by whom,
for how long, and did it expire". That is both the admin's management view and the buyer's
receipt, and its absence is why the current boost flow cannot be administered at all.

Boosting is reachable from every user's settings page, per the brief, via a shared
`BoostStore` component in `AccountSettings` -- the same one-component-every-role pattern.

The `CARD` path in `/api/boost/payment` is a simulation and global rule 4 forbids using it for
real fees. It stays simulated, clearly labelled, and the wallet path remains the real one.

### Coach Programs, Events and Shop: the fee rule

The owner's rule: **submitting is free for a free listing and paid for a paid one.** So the
fee is a property of the listing's own pricing, not a flat tax, and it is read from an
admin-editable row (global rule: no hard-coded fees in feature code) rather than a constant.

A free program or event submits straight to `PENDING_APPROVAL`. A paid one submits to
`PENDING_APPROVAL` too -- review comes first, because taking money for a listing that is then
rejected is the worst ordering -- and the fee falls due on approval, before publication. This
is exactly the `PromotionRequest` state machine, which is why these pages use it rather than
inventing a parallel one.

Shop is two halves on one page, as the owner described: the coach buys tools, and the coach
uploads her own digital products, which the system aggregates onto `/shop`. Digital only,
enforced server-side on the seller path, not merely defaulted in the form.

`AICreator` is not deleted -- the AI-assist idea is good and `src/lib/ai/agents.ts` is the
sanctioned way to do it. It is replaced on these pages by real create/list/submit tooling, and
its simulated model and lying toast go.

### Set your store

A new coach settings page that mounts the storefront editor plus the pieces the owner listed:
about, services offered, schedule booking, digital products, reviews, education and
certifications, and current and completed work. The last of those has no section kind, so a
`WORK` kind is added to `CoachStorefrontSectionKind` and `SECTION_KINDS`.

`AccountSettings` is shared by four role dashboards, so the Events card cannot simply be cut.
It gains two optional props -- one to drop the Events card, one to inject a card above it --
and only the coach dashboard passes them. Every other role's settings page is byte-identical
in behaviour.

### Group Oversight

`GroupOversightTable` already encapsulates the whole feature, so each dashboard gets a thin
route that mounts it inside its own layout, and `/oversight/groups` becomes a redirect that
sends each role to its own. The coach and ambassador sidebars point at their in-dashboard
route, and the admin sidebar gains the item it never had. The `leavesAdmin` affordance in the
admin layout stays where it is -- it describes the staff case-review link, not this one.

## Non-goals

- Newsletters (deferred; no model exists).
- Replacing the `CARD` boost simulation with real Stripe.
- Rewriting `/events` off its sample-data fallback (the fallback is deliberate and documented
  in `events-directory.ts`; only `/programs`, which reads nothing at all, is wired here).
- A second product model for coach digital goods.

## Verification constraints in this session

There is no Postgres in this cloud session, so `prisma migrate diff`, `migrate deploy`,
`db:check` and every `*.integration.test.ts` suite cannot run here. The migration SQL is
hand-written and reviewed against the schema diff by reading. Verification is `tsc --noEmit`,
`npm run lint` and the 210 node-env unit suites. The owner must run `migrate deploy`,
`npm run db:check` and `npm run test:db:reset` before the integration suites will pass.
