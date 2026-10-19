# Money custody, clearing, withdrawals, refunds and disputes

Date: 2026-10-18
Status: design, awaiting owner approval
Supersedes parts of: 2026-10-13-slice-23-shop-sellers-design.md (withdrawal
timing and the earning hold), and the live refund policy page.

## Intent

MyVow's money system grew one surface at a time. Counseling got escrow with a
dispute pipeline. The shop got a seller ledger with self-service withdrawals.
Coach products got their own order state machine. Courses got their own payout
cron. Each is sound on its own, but they disagree about three things that
matter: who holds the money, how long it waits, and who decides a refund.

This design settles those three questions once, for every surface, and adds the
two pieces that are missing entirely: a buyer-to-seller dispute path that does
not start at an admin's desk, and add-ons, so that a buyer who wants more work
has somewhere to put the request other than a refund claim.

The why, in the owner's framing: all money belongs on Stripe, MyVow should
carry as little liability as possible, everybody who is owed money should get
it on a Friday, and a refund should be settled between the two people who made
the deal before anyone else is involved.

## Goals

- One custody rule, one clearing rule and one withdrawal path across
  counseling, shop, coach products, courses and services.
- A refund outcome that a buyer and a seller can reach themselves, with admin
  as the escalation rather than the first step.
- A predictable weekly money cycle: requests in by Thursday, money out Friday.
- A named human authorising every outbound movement of money, over a figure the
  system has already verified.
- Add-ons, so scope growth is a purchase and not a dispute.
- Money-moving code in one place, under restricted review.

## Non-goals

- MyVow holding funds in a MyVow bank account. Funds sit in the platform Stripe
  balance and move to connected accounts.
- Self-service recovery for any of this. Where a human gate exists, it is a
  human.
- Crypto wallets. `walletKind` already reserves the dimension; nothing here
  uses it.
- Non-US jurisdictions. Owner confirmed US-only on 2026-10-18, so no EU or UK
  statutory withdrawal right is modelled.
- Instant withdrawals, express payouts, or any same-day money movement.

## Anti-goals

Things that would make this a failure even if it shipped and worked:

- A refund the platform promised but cannot execute, because the money has
  already left for a connected account that is now empty.
- An admin rubber-stamping refund figures a machine chose. The existing design
  already guards this deliberately and that guard must survive.
- A seller pressured into a refund percentage outside the policy band by a
  buyer threatening a review.
- A buyer with a legitimate claim whose only remaining move is a chargeback.
  Chargebacks cost a fee each, and a sustained rate above roughly 0.75% puts
  the Stripe account under review, which for this platform is existential.
- Money logic reachable from a public route, or a money constant hardcoded
  where it cannot be audited.

## Constraints

Standing repository rules that apply to every task in this design:

- Plain ASCII only in source and docs. Non-ASCII is silently transliterated.
  In a JavaScript string expression use a backslash-u escape, never an
  HTML entity, which is not decoded there.
- `.env*` is gitignored with "No exceptions". Never force-add any env file.
- `*.md` is gitignored except `README.md`, `docs/*.md`,
  `docs/superpowers/specs/*.md` and `docs/superpowers/plans/*.md`.
- User PII (`firstName`, `lastName`, `phone`, `address`) is never read outside
  `src/lib/identity.ts`.
- Prisma migrations: `migrate diff --from-migrations` then `deploy`, never
  `--from-schema-datasource`. Strip the pgvector `DROP INDEX` every diff
  emits. Every new model must be classified in
  `src/lib/residency/classification.ts`.
- Git: merge into local `main`. No pull requests. Do not push; the owner
  pushes.
- No money constant hardcoded at a call site. Every threshold, window and
  percentage is an env-backed accessor with a validated range and a documented
  default, matching the existing `shopEarningHoldDays` shape.

Owner security constraints, verbatim in substance:

- No money-related logic accessible publicly. No hardcoded values or anything
  that creates liability.
- All money on Stripe Connect.
- Stripe must authenticate the account before any money moves out of the Stripe
  Connect account.
- Money models and related logic organised in a directory only the GitHub admin
  can change.

## What v1 already does

This matters because most of this design is an extension, not a build. A
builder who rewrites any of the following has misread the design.

### The ledger

`ShopSellerLedgerEntry` is the single append-only ledger for every kind of
earning. A database trigger rejects UPDATE and DELETE; a refund or a failed
withdrawal is a new opposite entry, never an edit.

- `src/lib/shop/ledger.ts` -- `creditSales` credits shop lines at
  `paidAt + shopEarningHoldDays()`, default 7 days. `sellerBalance` splits
  `availableCents` from `pendingCents` and reports `nextAvailableAt`. Negative
  available balances are already expected and commented: "can be negative after
  a refund of withdrawn money".
- `src/lib/wallet/wallet.ts` -- `creditEarning` writes `SESSION_EARNING`,
  `COURSE_EARNING` and `SERVICE_EARNING` to the same table with `availableAt`
  set to now, because escrow was the waiting period. `reverseEarning` claws
  back in full even past zero: "the next earnings repay it".

### Withdrawals

`src/lib/shop/payouts.ts` -- `withdraw()` is currently self-service and
immediate: a `pg_advisory_xact_lock` per seller, a balance read and debit in
one transaction, then `stripe.transfers.create` keyed by the payout id so a
retry cannot pay twice. A Stripe refusal writes `WITHDRAWAL_RETURN`.
`minWithdrawalCents()` defaults to 100 cents. `ShopPayout` carries REQUESTED,
PAID and FAILED.

Destinations are Stripe Connect Express accounts. A coach who onboarded as a
counselor reuses that account, so nobody onboards twice. Stripe holds identity
and bank details; MyVow never sees them.

### Disputes, for counseling only

`DisputeClaim` plus `DisputeTriage`, with claim types `SCOPE_FAILURE`,
`QUALITY_SHORTFALL` (capped at 7000 bps, "some value was delivered") and
`MISREPRESENTATION` (always full). Statements are encrypted as PHI.

The flow today: a buyer files with a requested figure in basis points, which
clears `autoReleaseAt` and moves the escrow to `DISPUTED` so the money freezes;
the counselor has 48 hours to post a text reply; an AI writes a structured
brief that deliberately carries no refund figure; a named admin sets the final
percentage. `PlatformGoodwillPayment` exists for platform-funded gestures and
structurally cannot draw on escrow.

Every claim reaches an admin. There is no path where the two parties settle.

### Orders

`src/lib/coach-products/order-state.ts` is a pure transition table:
`PENDING -> PAID -> DELIVERING -> DELIVERED -> ACCEPTED`, with
`DELIVERED -> DELIVERING` by the buyer, once, because "a buyer rejecting
delivery must not be a dispute: the coach fixing the work is the normal case".
Auto-accept after `COACH_PRODUCT_ACCEPTANCE_DAYS`, default 3. A transfer waits
`COACH_PRODUCT_PAYOUT_HOLD_DAYS`, default 7, after acceptance. Refunds at every
state are admin-only.

### Products

`ShopProduct.isPhysical` defaults true, and the schema records the owner's
2026-10-13 decision: a seller lists digital products only; only MyVow sells
physical goods. `creditSales` skips MyVow's own lines, so physical goods are
never credited to any seller.

## Decisions

Everything in this section is the owner's decision unless marked "my call",
which means the builder should treat it as a reasoned default that the owner
has not separately confirmed.

### D1. Custody: funds stay in the platform Stripe balance until payout

Money remains in MyVow's Stripe platform balance and moves to a seller's
connected account only at payout. This is the existing behaviour and it is
confirmed, not changed.

The owner's earlier framing was that all money should sit on the Stripe Connect
dashboard. The reason this resolves to the platform balance is that the two
requirements pulled against each other: moving funds to connected accounts as
they are earned would mean refunds need `transfer_reversal` against an account
that may be empty, which either fails outright or, with
`debit_negative_balances`, debits the seller's bank. That destroys the
negative-balance mechanic the owner wants ("coach will have minus on his
account, which will be covered whenever the account has positive"), which works
precisely because the money has not left yet.

Funds in the platform balance are held by Stripe, not in a MyVow bank account.
This is Stripe's separate-charges-and-transfers marketplace model.

Open legal item, flagged not answered: whether holding briefly implicates state
money-transmitter rules is a question for counsel, not for this document.

### D2. Clearing: three days for services, same-day for digital sales

- Service, session and course earnings clear **3 days** after they are
  credited. This replaces `creditEarning`'s immediate availability.
- Digital shop sales clear **same-day**, because D7 makes a digital purchase
  final after 7 hours. The existing 7-day `SHOP_EARNING_HOLD_DAYS` guards
  against a refund the policy no longer permits.
- Physical goods are MyVow's own and are credited to no seller, so no clearing
  rule applies.

Both values stay env-backed accessors with validated ranges.

Note for the builder, and the reason this dial matters less than it looks: the
Friday-only payout cycle dominates it. Money earned on a Monday waits until
Friday whatever the clearing says; money earned Friday afternoon waits nearly a
week. Clearing only changes an outcome for money earned Tuesday through
Thursday.

### D3. The withdrawal window

The withdraw control is active only between **Thursday 16:00 and Friday 08:00**
in the IANA zone `America/New_York`, and greyed out at all other times. The
zone is deliberately `America/New_York` and not a literal EST offset: literal
EST is UTC-5 year round and would open every window an hour late from March to
November.

The queue is **first come, first served**.

The threshold is a balance of **$100 or more**. This raises
`minWithdrawalCents` from its current 100 cents to 10000 cents.

The owner's rationale, recorded because it shapes version 2: the window exists
so everybody receives money on Friday, and the pattern of requests it produces
is data to improve against later.

### D4. Withdrawal becomes a request plus a human gate

A withdrawal is no longer self-service. The flow:

1. The seller clicks withdraw inside the window. The system writes a withdrawal
   request, debits the ledger under the existing advisory lock, and records the
   queue position by request time.
2. The system verifies the figure automatically against Stripe's balance API
   and the seller's connected-account flags, before any human sees it. Stripe
   must report the account able to receive the transfer; this is the owner's
   "Stripe must authenticate our account before we move any money".
3. An admin authorises a **pre-verified** figure. The admin is approving an
   already-checked number, not calculating one.
4. On authorisation the existing `createTransfer` path runs, keyed by the
   payout id, exactly as today.
5. A rejection writes a `WITHDRAWAL_RETURN` entry, as a Stripe failure already
   does, because the ledger is append-only.

`ShopPayout` gains the states this implies. The transition table pattern in
`order-state.ts` is the model: a pure table, with every move made by an
`updateMany` whose WHERE names the source state, so a raced second
authorisation changes nothing.

My call: an admin may not authorise their own withdrawal. The resolve route
already names the acting user for accountability; the same applies here, and a
self-authorisation is refused.

### D5. Refunds run Monday to Thursday and pay out on Friday

- Refund requests are worked Monday through Thursday.
- The cutoff is **Thursday 16:00** `America/New_York`, the same instant the
  withdrawal window opens.
- A request arriving after the cutoff is worked from the following Monday.
- Refunds are **sent on Friday only**.

Sequencing requirement, and the whole model depends on it: the Friday run must
settle refunds **before** payouts, and a disputed amount must leave the payable
balance the moment a dispute opens. The counseling path already does the second
half -- filing a claim clears `autoReleaseAt` and moves the escrow to
`DISPUTED`, commented "without this a claim filed at hour 71 would be overtaken
and the money gone before anyone read it". That freeze must extend to every
surface.

### D6. What a full refund is, and what it returns

A full refund applies only to work, a task or a gig that was **not attended to
at all**.

A full refund returns the price and **not** the transaction fee. A buyer who
paid $35 plus a transaction fee receives $35.

This is arithmetically sound rather than a margin: Stripe retains its
processing fee on refunds, so the retained portion covers a cost MyVow has
already borne. It must be disclosed before purchase to be defensible.

My call: MyVow's platform commission is returned in proportion to what the
buyer gets back, and retained in proportion to what the seller keeps. The owner
set the fee at 17% plus the transaction fee but did not say how commission
behaves on a partial refund, and charging full commission on a partially
refunded order would mean MyVow earning more per dollar on a disputed job than
a clean one.

### D7. Digital products are final after seven hours

- Digital products are refundable within **7 hours** of purchase and final
  thereafter.
- Physical products remain refundable. Only MyVow sells physical goods.
- US-only, so no statutory withdrawal right is modelled.

This supersedes the 14-day cooling-off period currently promised on the live
refund policy page. Because that page is live, the change is material and
adverse.

My call: the policy page is versioned with an effective date and the new rule
binds purchases made on or after it. Purchases made under the published 14-day
promise keep it. Changing the terms of a completed sale after the fact is the
kind of thing that produces chargebacks, which is the one outcome this design
is most trying to avoid.

### D8. The refund bands for attended work

Where a seller attended the work and has evidence they followed the buyer's
instructions, or solved the problem by a different method the buyer then
rejected, the seller keeps **40% to 80%** of the agreed price. The buyer is
refunded the remainder, so 20% to 60%.

A seller **forfeits everything** where they attended but failed to follow the
buyer's instructions, or completed less than 40% of the task.

There is **no refund** where the work was completed to the agreed instructions
and the buyer then remembered something, wanted the scope expanded, or wanted
it done a different way. That is what add-ons are for (D12).

The onus is explicit on both sides: a seller is expected to confirm they
understand what the buyer wants before starting, and a buyer is expected to
explain it to the seller's understanding before agreeing to work together.

These map onto the existing claim types without a new taxonomy:

| Situation | Refund to buyer | Existing type |
|---|---|---|
| Not attended at all | 100% | `SCOPE_FAILURE` |
| Attended, instructions followed, buyer rejected | 20-60% | `QUALITY_SHORTFALL` |
| Instructions ignored, or under 40% complete | 100% | `SCOPE_FAILURE` |
| Completed as agreed, buyer changed their mind | none | claim denied |

The 20-60% band sits inside the existing 7000 bps quality-shortfall cap, so the
cap survives and the band tightens it.

### D9. The band binds a mutual agreement too

A buyer and a seller may not agree a figure outside the band. My call, offered
to the owner and not objected to: if any figure were allowed, a seller
pressured with "100% or I leave a bad review" would lose exactly the protection
the 40% floor exists to provide, and the owner's own abuse list (D13)
establishes that this pressure is real.

### D10. Dispute resolution: the parties first, admin as the final step

The buyer must try to resolve with the seller. Admin is the escalation, not the
entry point -- modelled on Fiverr, which mediates first and decides when
mediation fails.

The flow, as an extension of the existing pipeline:

1. The buyer opens a claim against the order with a requested percentage and a
   statement. The money freezes on filing (D5).
2. The seller responds within the existing 48-hour window
   (`COUNSELOR_REPLY_HOURS`) with a statement **and a counter-offer
   percentage**. The counter-offer is the new part; today the reply carries
   text only.
3. The buyer accepts or rejects the counter-offer. An acceptance resolves the
   claim with **no admin involvement** and queues the figure for the Friday
   run.
4. A rejection, or silence from either side past its deadline, escalates to
   admin. The existing AI triage brief and the named-admin resolve route take
   it from there, unchanged.

This needs a state for the seller's counter-offer awaiting the buyer. The
existing `DisputeStatus` enum has `AWAITING_COUNSELOR`, `AWAITING_REVIEW`,
`RESOLVED` and `WITHDRAWN`; a buyer-facing state joins them.

Two properties of the existing design must survive intact:

- The triage brief carries **no refund figure**, for the documented reason that
  a suggested number anchors reviewers hard enough to turn "a human finalises
  every refund" into rubber-stamping, and would let a model change silently
  shift outcomes across sellers' incomes.
- Every admin resolution names the acting user.

My call on deadlines: the buyer gets the same 48 hours to accept or reject that
the seller gets to counter. Symmetry is easier to explain in the policy than
two different numbers, and the Thursday cutoff is the real clock anyway.

### D11. Disputes extend to every surface

The bulk of the build. Shop orders, course sales and coach product orders each
have an admin-only refund route and no buyer-facing dispute at all. They join
the pipeline above.

My call: these reuse the existing encrypted-statement treatment. It is already
built, costs nothing additional, and a dispute about faith-based coaching can
contain the same class of material as a counseling dispute.

### D12. Add-ons

A buyer who wants more than was agreed, on work already started, buys an
add-on. The seller decides whether to do it free or for a fee.

This is new. No add-on model exists in the schema. It is also the preventive
half of this whole design: without somewhere to put a scope request, scope
growth arrives as a refund claim, and D8 denies it.

The owner asked for this as a feature across task, gig, session, work and
add-on. The builder should read that as: add-ons attach to the existing order
and booking surfaces rather than becoming a fourth kind of purchase.

### D13. Abuse carries penalties, and a human applies them

Abusive conduct is an offence with a penalty. A buyer can lose a refund or
their funds and be blocked from the platform for abusing, bullying, stalking,
insulting, provoking, inciting, accusing, lying, name-calling, antisemitic or
anti-tribal conduct, and anything else unwholesome of partnership. The terms
and conditions carry the full list.

My call, and the owner should check this one: **no money penalty is applied
automatically.** Several items on that list -- lying, accusing, provoking --
cannot be adjudicated objectively, and forfeiting someone's money on an
automated reading of them would manufacture the disputes this system exists to
settle. Detection flags for human review; a named admin applies any forfeiture
or block, the same accountability the resolve route already requires.

The platform already runs AI moderation for the Covenant community. That is the
detection surface to extend rather than a new one.

### D14. A low refund rate improves visibility

Sellers are expected to keep refunds low, and a low rate increases their
visibility. `src/lib/coach-ranking.ts` already exists from Slice 24 and is
where this belongs. Extend it; do not build a parallel ranking.

### D15. Money code moves to a restricted directory

Money models and money-moving logic are organised so that only the GitHub admin
can change them. No `CODEOWNERS` file exists in the repository today.

My call on mechanism: a `CODEOWNERS` file naming the owner for the money paths,
which is the standard tool for this. It is worth the owner knowing what it does
and does not do: `CODEOWNERS` requires the owner's review on a pull request,
and this repository's workflow is to merge into local `main` without pull
requests, so on its own it enforces nothing here. Making it bite needs branch
protection on the GitHub remote requiring review before merge. That is an
owner-owned repository setting, not a code change, and it is listed under
owner-owned steps below.

## Left to the builder

- The file and directory layout of the restricted money area, and which
  existing files move into it. Moving files changes import paths across a large
  surface; sequence it so the suite stays runnable.
- The exact `ShopPayout` and `DisputeStatus` state tables, following
  `order-state.ts`: pure, database-free, with `sourcesFor` driving every
  `updateMany` WHERE.
- Whether the Friday run is one cron or two ordered ones. The requirement is
  only that refunds settle before payouts.
- The add-on data model and its attachment points.
- The refund policy page rewrite, section by section, against the 12 sections
  already there.
- Test coverage. Non-negotiable: the clearing boundary at exact equality, the
  window boundary across a daylight-saving transition, a mutual agreement
  outside the band being refused, the band's 40% and 80% edges, a
  self-authorised withdrawal being refused, the freeze-on-filing for each new
  surface, and the Friday ordering of refunds before payouts.

## Owner-owned steps

- Branch protection on the GitHub remote requiring the owner's review for the
  money paths, without which `CODEOWNERS` enforces nothing (D15).
- Legal review of the refund policy rewrite before it goes live, particularly
  the transaction-fee retention in D6 and the supersession of the 14-day
  promise in D7.
- Counsel on state money-transmitter exposure for funds held in the platform
  balance (D1).
- `SHOP_MIN_WITHDRAWAL_CENTS` set to 10000 in the deployed environment, and the
  new clearing and window values set alongside it.

## Phasing

This is larger than the custody change the owner and I originally scoped
together, because the dispute and add-on work emerged during the same
conversation. A plan should phase it:

1. Custody confirmation, clearing changes, the withdrawal window, the admin
   gate, the course migration to the wallet (R1), the balance-floor escape
   routes (A6), chargeback handling on every surface (A2), and the restricted
   directory. This is the money-safety core.
2. The fee repricing (A1): all transaction fees from the buyer on every
   surface, with the seller terms versioned and re-accepted (R7). This comes
   before the dispute work because the refund bands are percentages of a figure
   it changes.
3. The buyer-to-seller dispute path on counseling, where the pipeline already
   exists.
4. Disputes extended to courses and coach products, and admin-only disputes on
   the shop (R4).
5. Add-ons.
6. The refund policy page, the abuse ladder, and the ranking link.

Phases 3 and 4 are the ones that reduce chargeback risk, so they should not
drift far behind the first two.

## Builder check resolutions (2026-10-18)

A fresh engineer read this document against the codebase before it went to the
owner. Their findings are resolved below. These amend the decisions above and
take precedence where they conflict.

### R1. Courses join the wallet; the course payout cron is retired (amends D2)

`runCoursePayouts` transfers each course sale straight to the coach's connected
account 7 days after purchase, bypassing the wallet entirely, so D2's "course
earnings clear 3 days after they are credited" has nothing to attach to. Coach
products were migrated to `creditEarning`; courses never were.

My call: courses move to `creditEarning`. Consequences the plan must carry --
the payout cron is deleted, `refundSale`'s `reverseTransfer` path re-points at
`reverseEarning`, and sales already in flight are grandfathered through the old
path rather than migrated. A coach paid automatically today will instead
request on a Thursday, clear the $100 floor and wait for an admin. That is the
intended trade, not an oversight, and it belongs in phase 1.

### R2. Authorisation marks a payout eligible; the Friday run transfers (amends D4)

D4 step 4 read as an immediate transfer, which an admin authorising at Thursday
17:00 would fire before the Friday refund settlement that D5 makes a hard
ordering requirement.

My call: authorisation moves the payout to an `AUTHORISED` state and the Friday
run performs the transfer. The Stripe call lives in the run, not in the
authorisation route.

### R3. A 7-hour digital refund is self-service and immediate (amends D5, D7)

A right with a 7-hour clock, worked Monday to Thursday and paid on Friday, is
not a right. A buyer purchasing Friday 10:00 and asking at 14:00 is inside
their window and would otherwise wait a week.

My call: the 7-hour refund is a lighter `RefundRequest`, not a `DisputeClaim`
-- one click, executed on request, with no seller reply window, because a
48-hour reply window cannot fit inside a 7-hour right. The Monday-to-Thursday
working rule and the Friday send govern *disputed* refunds, the ones needing a
human. A seller's digital sale clears same-day (D2) precisely because this
window closes in hours.

### R4. The shop goes straight to admin, with no party-to-party stage (amends D10, D11)

`src/lib/shop/ledger.ts` records that buyers are never named to a seller and
"the shop has no business handing one out". A party-to-party exchange of
statements would reverse that deliberate privacy decision. And since physical
goods are MyVow's own, a buyer negotiating with the seller would be negotiating
with MyVow, whose admin is also the stated escalation.

My call: shop disputes stay admin-only, as they are today. This shrinks phase
3.

### R5. A counter-offer is validated against the 20-60% band (amends D9)

`DisputeClaim.claimType` is chosen by the filer, and `assertClaimBounds` lets
`SCOPE_FAILURE` request 100%. So a buyer selecting `SCOPE_FAILURE` would unlock
a 100% settlement and D9's 40% seller floor would never bind -- which is
exactly the review-threat pressure D9 exists to stop.

My call: a mutual settlement is validated against 20-60% whatever claim type
the buyer selected. A settlement above 60% is reachable two ways only -- the
seller offers it themselves, or an admin adjudicates it. That keeps the floor's
protection without blocking a seller who wants to refund in full.

### R6. The resolution route is a first-class field, and settlements weigh less (amends D14)

If a settlement the seller volunteered counted against them identically to a
claim an admin upheld, the rational seller would refuse every settlement and
escalate -- the opposite of D10's purpose, and it would undo the
chargeback reduction phases 2 and 3 exist to deliver.

My call: `DisputeClaim` records whether the outcome was settled, adjudicated or
denied; `coach-ranking.ts` reads it; a voluntary settlement weighs less than an
adjudicated loss; a denied claim does not count against the seller at all.

### R7. Seller terms are versioned and re-accepted (amends D3)

`TAKE_RATE_TERMS` in `src/lib/coach-marketplace.ts` promises a payout "released
on successful confirmation of completed client milestones", with no weekly
window, no admin gate and no minimum. D3 changes all three.

My call: seller terms get the same versioning and effective date D7 gives the
buyer policy, with in-app re-acceptance before the new window binds an existing
seller.

### R8. Add-ons are child rows on the parent order (amends D12)

My call, because it is the one structural choice the delegated model depends
on: an add-on is a child of the parent order, not a sibling purchase. It
carries the parent's frozen take rate, runs its own clearing clock from its own
payment, freezes and refunds with the parent when the parent is disputed, and
-- whether paid or free -- extends the parent's acceptance window, which would
otherwise auto-accept after `acceptanceDays` out from under unfinished work.

### R9. Subscriptions and passes keep their existing terms (clarifies D7)

Most of the 14-day promise on the live page covers subscription plans and day
passes, not products, and `src/lib/ai/agents.ts` routes subscription refunds
through Stripe's self-serve portal, which MyVow does not control.

My call: D7's 7-hour rule governs digital *products*. Subscriptions, passes and
course enrolments keep their published terms and their Stripe-portal flow, and
the policy rewrite carves them out explicitly rather than describing a process
the platform cannot run.

## Open, awaiting the owner

Four questions went to the owner because only they can answer them and the
answer changes what gets built. This document is not plannable until they are
filled in.

- **O1. Does D6's transaction-fee retention apply outside the shop?** It is
  already true in the shop, where `pricing.ts` documents "refund = the product
  price only; transaction fees are kept". It is the opposite everywhere else:
  on counseling, courses and coach products the buyer pays only the price, the
  processor fee is deducted from the seller by `settleProcessorFee`, and
  `TAKE_RATE_TERMS` tells coaches in an accepted term that "on a full refund
  you bear none of it". Also unresolved by extension: D6's proportional
  commission is how `splitRefund` already behaves for escrow but the opposite
  of the shop, which keeps its admin fee in full.
- **O2. How long after delivery may a buyer dispute a service, gig or course?**
  Only counseling has a window today (`canFileClaim`, while HELD and before
  `autoReleaseAt`). Coach products and course sales have none, and their money
  is already credited 7 days after acceptance or purchase. If a dispute can
  open after the money has cleared, the freeze in D5 needs new hold and release
  ledger kinds that `sellerBalance` and `withdraw()` both read; if it can open
  after the money has reached a seller's bank, D1's premise stops holding.
- **O3. Who bears a chargeback?** `charge.dispute.created` is wired for escrow
  only and logs "chargeback with no matching escrow" for everything else.
  Extending disputes to shop, courses and coach products without this leaves
  real money leaving with no ledger row to explain it.
- **O4. Does a cleared balance below $100 have any route out?** D3's threshold
  means a seller holding $40 of cleared digital sales -- withdrawable today --
  can no longer reach it, possibly ever. Account closure, a dormancy sweep and
  an admin-initiated payout are the candidate escape hatches.

## Owner answers (2026-10-18)

### A1. All fees come from the buyer, on every surface (resolves O1)

The owner's answer to O1 is the third reading: "No, all comes from buyer."

So counseling, courses and coach products gain a buyer-side transaction fee,
matching the shop's existing model. The buyer pays price plus transaction fee;
a full refund returns the price and retains the fee (D6).

This is a repricing, and the plan must treat it as one. It touches:

- `settleProcessorFee` in `src/lib/escrow/money.ts`, which currently deducts
  the processor fee from the seller.
- `splitRefund`, whose invariant that `platformTake + counselorPayout ===
  gross` no longer describes what the buyer paid.
- `TAKE_RATE_TERMS` in `src/lib/coach-marketplace.ts`, which is an accepted
  seller term stating the coach bears the processor fee and bears none of it on
  a full refund. Both halves change, so this falls under R7's versioning and
  re-acceptance.
- Every price display and checkout total on counseling, courses and coach
  products.

This is large enough that it belongs in its own phase, ahead of the dispute
work, because the dispute bands are percentages of a figure this changes.

### A2. A chargeback is borne by whoever the money came from (resolves O3)

"If it comes from seller, seller bear it, if it comes from admin, admin bears."

So a chargeback against a seller's sale lands on that seller's wallet as a
negative balance, repaid from future earnings in the same way `reverseEarning`
already works. A chargeback against a MyVow sale -- physical goods,
subscriptions, passes -- is borne by MyVow.

This is consistent with the owner's general rule that the source of the money
is responsible for the refund. `charge.dispute.created` in
`src/app/api/webhooks/stripe/route.ts` must be extended from escrow-only to
every surface, and must write a ledger row in every case, so money never
leaves without an entry explaining it.

### A3. No automated money penalties, confirmed (resolves D13)

The owner's answer on the abuse list was "fix it then", confirming R-style
treatment: detection flags for human review, and a named admin applies any
forfeiture or block. No money moves on an automated reading of "lying",
"accusing" or "provoking".

### A4. Disputes extend to every surface, confirmed (confirms D11)

"Build it anyway." The cost of extending the pipeline to shop, courses and
coach products is accepted. R4 still stands within that: the shop's disputes
are admin-only, because buyer anonymity to sellers is a deliberate existing
decision and MyVow is the only seller of physical goods.

### A5. US-only, confirmed (confirms D7)

No EU or UK statutory withdrawal right is modelled.

### A6. A balance below the floor has three routes out (resolves O4)

The owner approved all three: account closure, a dormancy sweep, and an
admin-initiated payout. So the $100 threshold governs the seller's own
withdraw control, not whether their money is reachable at all.

The dormancy sweep is the one with a policy edge the builder should not invent:
it needs a dormancy period, a notice to the seller before it runs, and the same
Stripe verification and named-admin authorisation as any other outbound
movement (D4). It is not a path around the human gate.

### A7. The buyer wins only once a chargeback is in play (resolves O5)

"Only chargebacks." Admin concedes in the buyer's favour when a chargeback is
filed or credibly threatened, rather than contesting it -- contesting usually
loses, costs the fee regardless, and the loss still counts against the Stripe
account.

Everything else is unchanged: D8's 40-80% band stays in force, D9's floor keeps
binding a mutual settlement, and D10's order stands, with the parties first and
admin as the escalation rather than the entry point.

A conceded chargeback is not an adjudicated loss. Under R6 it is its own
resolution route, and the builder should not let it weigh on the seller's
ranking as though an admin had upheld a claim against them. The money still
lands on the seller under A2 where the sale was theirs.

### A8. Three days from delivery, and counseling is a gig (resolves O6)

Work is finalised 3 days after delivery, after which the buyer's window to ask
for a revisit is gone. Counseling is a form of gig and takes the same bands and
the same dispute rules -- but it has **no revisit**, because a session cannot
be re-performed.

This requires no change to either window, which is worth stating plainly so
nobody "fixes" them:

- `CLIENT_WINDOW_HOURS = 72` in `src/lib/escrow/ledger.ts` is already exactly
  3 days, set from `markCounselorComplete`, which is delivery.
- `acceptanceDays` in `order-state.ts` already defaults to 3, from delivery.

What does differ, and must be preserved rather than unified away: the gig state
table has `DELIVERED -> DELIVERING` by the buyer, once, which is the revisit.
Counseling escrow has no equivalent edge and must not gain one. "Counseling is
a form of gig" means it shares the bands and the pipeline, not that it shares
the revision step.

## Nothing open

Every question raised by the builder check or by this design has an answer
above. The document is ready to plan from once the owner approves it.
