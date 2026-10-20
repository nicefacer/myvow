# Refunds, Disputes, Add-ons and Conduct Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A buyer and a seller can settle a refund between themselves, inside a
published band, on a weekly cycle, with a named human only when they cannot
agree -- and a buyer who wants more work has somewhere to buy it instead of
claiming a refund.

**Spec:** `docs/superpowers/specs/2026-10-18-money-custody-refunds-disputes-design.md`
**Amendments (read first):** `docs/superpowers/specs/2026-10-20-refunds-disputes-conduct-amendments.md`

**Already built, do not rebuild:** the money safety core (custody, clearing,
the Thursday-to-Friday window, the verified-and-authorised payout gate, the
Friday run, chargebacks on every surface, the escrow chargeback freeze), the
refund band (`src/lib/money/refund-band.ts`), the chargeback recovery rule
(`src/lib/money/chargeback-loss.ts`), the weekly refund cycle
(`src/lib/money/refund-window.ts`), the digital-finality and full-refund
arithmetic (`src/lib/money/refund-policy.ts`), and the rewritten refund policy
page. The counseling dispute pipeline already exists end to end: `DisputeClaim`,
`DisputeTriage`, the AI brief with no figure in it, the named-admin resolve
route, and the freeze-on-filing. **This plan extends that pipeline; a builder
who rewrites it has misread the plan.**

**Architecture:** `src/lib/money/` keeps the policy modules. The dispute
pipeline grows a party-to-party stage in `src/lib/disputes/`, written as a pure
state table plus thin actions in the shape of
`src/lib/coach-products/order-state.ts`. Add-ons are child rows on the existing
order and booking models, never a fourth kind of purchase. The conduct track
lives in `src/lib/moderation/` and shares no module, column or function with any
of the above.

**Tech Stack:** Next.js App Router, TypeScript, Prisma/PostgreSQL, Stripe
Connect Express, Jest. Encrypted statements use the existing `encryptToBytes` /
`PHI_KEY_VERSION` pattern. Email uses the existing notification emitter.

## Global Constraints

- Plain ASCII only in source and docs. Verify with
  `perl -ne 'print if /[^\x00-\x7F]/' <file>` printing nothing.
- Every money threshold, window bound and percentage is an env-backed accessor
  with a validated range and a documented default. No money constant at a call
  site -- including in a policy page, an email or a React component.
- The ledger is append-only. A refund, a reversal or a chargeback is a new
  opposite entry, never an edit.
- Concurrency uses the conditional-claim pattern: `updateMany` with the liveness
  predicate in the WHERE, then check `count`, inside a transaction, under READ
  COMMITTED, with a comment saying so.
- Prisma: `migrate diff --from-migrations` then `deploy`, never
  `--from-schema-datasource`. Strip the pgvector `DROP INDEX` every diff emits.
  Classify every new model in `src/lib/residency/classification.ts`.
- Tests run as plain `npm test`, or `npx jest <path>` for a subset. Never pass
  `--runInBand`. The suite is not green: baseline a failing suite with
  `git stash` before blaming your change.
  Known failing before this plan starts:
  `__tests__/coach-product-order-routes.integration.test.ts` -> "the cron
  refuses a call without the bearer secret".
- Integration suites need `npm run test:db:reset` first, and Postgres on 5433.
- Git: commit per task, merge into local `main`. No pull requests. Do not push.

## The evenness test

Amendment M4 sets the hardest constraint in this plan: **neither side may have a
structural advantage**, and where a rule must break a tie it breaks for the
buyer by a hair (the owner's 50.5 / 49.5). Fiverr's failure is the thing to
avoid -- a buyer bypasses the seller, complains to staff, and the money goes
back whether or not they were right, so sellers end up working for free.

Every task below that adds a dispute rule must answer both questions in its
commit message:

1. **Does this let a seller excuse unfinished work?**
2. **Does this let a buyer trick a seller into working for free?**

The structural answers this plan commits to:

- **Symmetric deadlines.** 48 hours for the seller to answer, 48 for the buyer
  to accept or reject. One number, easier to publish, and neither side gets
  more time to apply pressure.
- **Silence escalates; it never decides.** A missed deadline by either side
  sends the claim to a named human. It does not award the money to the other
  party. This is the single most important rule in the plan: a default-win on
  silence is exactly how a buyer gets free work, and a default-loss on silence
  is how a seller gets robbed by a buyer who files and goes quiet.
- **The band binds everybody**, including staff, and a figure outside it is
  refused rather than clamped (built, `refund-band.ts`).
- **No figure from a machine.** `DisputeTriage` carries no percentage by
  design, and nothing in this plan adds one. A suggested number anchors
  reviewers hard enough to turn "a human decides" into rubber-stamping.
- **Evidence obligations are symmetric.** The buyer states what was agreed and
  what was delivered; the seller shows what they did and that they followed the
  instructions. Neither side's claim succeeds on assertion alone.
- **The tie-break is the owner's figure.** Where a reviewer records that the
  evidence is genuinely balanced, the resolution is 5050 bps to the buyer --
  half, plus the owner's half-point. Task 7 makes this an explicit, recorded
  reason rather than a default the UI offers, so it cannot become the lazy
  answer to every hard case.
- **Conduct cannot touch money** (M3), so an accusation is never a bargaining
  chip in a dispute.

---

## Phase A: the refund queue and self-service refunds

### Task A1: The refund request model and its state table

**Files:**
- Create: `src/lib/money/refund-state.ts`
- Modify: `prisma/schema.prisma` (new `RefundRequest` model, new `RefundRequestStatus` enum)
- Create: `prisma/migrations/<timestamp>_refund_requests/migration.sql`
- Modify: `src/lib/residency/classification.ts`
- Test: `__tests__/money-refund-state.test.ts`

**Interfaces:**
- Produces: `REFUND_STATUSES`; `type RefundStatus = 'AGREED' | 'QUEUED' | 'SENT' | 'FAILED' | 'CANCELLED'`;
  `canTransition(from, to, by: 'SYSTEM' | 'ADMIN'): boolean`; `sourcesFor(to, by): RefundStatus[]`; `isTerminal(status): boolean`.

The table:

```
AGREED    -> QUEUED, CANCELLED      (SYSTEM queues it for a run; ADMIN cancels)
QUEUED    -> SENT, FAILED           (SYSTEM, in the Friday run)
SENT, CANCELLED -> terminal
FAILED    -> QUEUED                 (SYSTEM retries in the next run)
```

`RefundRequest` columns: the surface (`ESCROW | SHOP_ITEM | COURSE_SALE | COACH_ORDER`),
the surface row id, `buyerUserId`, `sellerUserId` (nullable for a MyVow sale),
`refundBps`, `refundCents`, `retainedFeeCents`, `agreedAt`, `dueRunAt`
(from `refundRunFor`), `status`, `gatewayRefundRef`, `failureReason`,
`settledAt`, and the claim it came from (nullable: a 7-hour digital refund has
no claim).

Why a row rather than a queue table per surface: the Friday run has to settle
every refund in one ordered pass before any payout, and `settleRefunds` is
already the seam it calls (`src/lib/money/refund-settlement.ts`).

- [ ] Step 1: Write the failing tests (edges, sources, terminals, and that a
      SELLER actor can never move a refund at all).
- [ ] Step 2: Run them; expect a module-not-found failure.
- [ ] Step 3: Implement the pure table.
- [ ] Step 4: Add the model, migrate, classify for residency (it holds no PHI;
      it holds money figures and two user ids).
- [ ] Step 5: Run the tests.
- [ ] Step 6: Commit.

### Task A2: queueRefund, and the Friday run that sends it

**Files:**
- Create: `src/lib/money/refund-queue.ts`
- Modify: `src/lib/money/refund-settlement.ts` (fill the seam; keep its ordering guarantee)
- Test: `__tests__/money-refund-queue.integration.test.ts`

**Interfaces:**
- Consumes: `refundRunFor`, `fullRefundCents`, `assertSettlementBps`, the gateway.
- Produces: `queueRefund(input): Promise<{ refundId: string; dueRunAt: Date }>`;
  `settleRefunds(now): Promise<number>` (replacing the stub that returns 0).

Rules the tests must pin:

- A refund agreed before the cutoff is dated for that week's run; one agreed
  after it is dated a week later (`refundRunFor` already decides this -- the
  test asserts the row, not the arithmetic).
- `settleRefunds` sends only rows whose `dueRunAt` has passed, oldest first,
  and is a no-op when none has.
- It runs BEFORE any payout in the same run, and if it throws, nobody is paid.
  That ordering is already wired and tested in
  `__tests__/money-friday-run.integration.test.ts`; keep that test passing.
- The gateway refund is idempotent per `RefundRequest` id, and a gateway failure
  moves the row to FAILED with the reason rather than retrying inside the run.
- The seller's ledger is debited the refunded share at send time, never at
  agreement time, and a debit inside its clearing window matures with the credit
  it cancels (same rule as a chargeback).
- A full refund returns the price and retains the transaction fee
  (`fullRefundCents`), and the retained figure is stored on the row so a receipt
  can show it.

### Task A3: The self-service digital refund inside 7 hours

**Files:**
- Create: `src/app/api/orders/[orderId]/refund-digital/route.ts` (buyer-facing)
- Modify: the three digital sale paths (`src/lib/shop/orders.ts`, `src/lib/course-builder/sales.ts`, `src/lib/coach-products/orders.ts`) to expose a purchase instant the route can read
- Test: `__tests__/digital-refund-route.test.ts`, plus an integration test per surface

Resolution R3 says a 7-hour digital refund is immediate rather than queued for
Friday, because the money has not cleared and no seller has been paid. Honour
that: this path refunds through the gateway at once and writes a `SENT`
`RefundRequest` for the record.

Rules to pin: inside the window it succeeds; at exactly the deadline it is
refused with the deadline named; a purchase made before the policy's effective
date returns `earlier-policy` and routes to support rather than being decided
here (`digitalRefundable` already returns that verdict); a physical line is not
this route's business; and only the buyer who paid can call it.

---

## Phase B: the dispute system

### Task B1: The counter-offer state and its columns

**Files:**
- Create: `src/lib/disputes/claim-state.ts`
- Modify: `prisma/schema.prisma` (`DisputeStatus` gains `AWAITING_CLIENT`; `DisputeClaim` gains counter-offer and deadline columns)
- Create: `prisma/migrations/<timestamp>_dispute_counter_offer/migration.sql`
- Test: `__tests__/dispute-claim-state.test.ts`

The flow, as D10 set it out and M6 confirms:

```
AWAITING_COUNSELOR -> AWAITING_CLIENT   (seller answers with a counter-offer)
AWAITING_COUNSELOR -> RESOLVED          (seller accepts the buyer's figure outright)
AWAITING_COUNSELOR -> AWAITING_REVIEW   (seller's deadline passes)
AWAITING_CLIENT    -> RESOLVED          (buyer accepts: no staff involvement)
AWAITING_CLIENT    -> AWAITING_REVIEW   (buyer rejects, or their deadline passes)
AWAITING_REVIEW    -> RESOLVED          (a named human decides)
any open state     -> WITHDRAWN         (the buyer drops it)
```

New columns: `counterOfferBps`, `counterOfferAt`, `clientDecisionDueAt`,
`settledBy` (`PARTIES | ADMIN`), and `encryptedCounterOfferNote`.

`AWAITING_CLIENT` is the only new enum value. Note for the builder: the existing
`OPEN_CLAIM_STATUSES` in `src/lib/escrow/claims.ts` decides whether a won
chargeback may unfreeze an escrow -- **add `AWAITING_CLIENT` to it**, or a claim
awaiting the buyer stops counting as open and the freeze lifts under them.

### Task B2: The party-to-party actions

**Files:**
- Create: `src/lib/disputes/settle.ts`
- Test: `__tests__/dispute-settle.integration.test.ts`

**Interfaces:**
- `respondToClaim({ claimId, sellerUserId, statement, counterOfferBps? })`
- `decideCounterOffer({ claimId, buyerUserId, accept })`
- `escalateOverdueClaims(now)` -- the cron, for both deadlines
- `settleAgreedClaim(claimId, bps)` -- queues the refund via `queueRefund`

Rules to pin, each of them an answer to the evenness test:

- Every figure passes `assertSettlementBps`: a counter-offer, an acceptance and
  a resolution alike.
- An acceptance settles with no staff involvement and queues the figure for the
  next run. `settledBy` records `PARTIES`.
- A missed deadline on EITHER side escalates to `AWAITING_REVIEW`. Nothing
  defaults to a win.
- A seller may counter once. A second counter is refused: an unlimited
  negotiation is a pressure tactic against whichever party needs the money
  more.
- The money stays frozen throughout, on every surface (Task B4).
- A claim on an escrow a card dispute has frozen cannot be settled at all --
  `EscrowChargedBackError` already refuses, and the route turns it into a 409.

### Task B3: Claim chat, tickets, and the emails

**Files:**
- Create: `src/lib/disputes/messages.ts`, `src/lib/support/tickets.ts`
- Modify: `prisma/schema.prisma` (`DisputeMessage`, `SupportTicket`, `SupportTicketMessage`)
- Create the migration; classify all three models for residency
- Create: the buyer, seller and admin UI under the existing dashboards
- Test: one integration suite per module, plus a route test per surface

The owner asked for four surfaces (M4). The claim is the money path; the chat
lives inside the claim so that agreement happens where the evidence is, and so
that a reviewer reading an escalation sees what was actually said; the ticket is
a complaint that is not yet a money claim, and the entry point for a conduct
report, which routes to moderation and never to the money path; the email is
sent at every state change, because a deadline nobody was told about decides
money unfairly.

Statements and messages are encrypted with the existing treatment: a dispute
about faith-based coaching carries the same class of material as a counseling
dispute (D11).

### Task B4: Disputes on every surface

**Files:**
- Create: `src/lib/disputes/surfaces.ts` (one adapter per surface)
- Modify: the shop, course and coach-product order paths to freeze on filing
- Test: an integration suite per surface

An adapter answers five questions per surface: who the buyer is, who the seller
is, what the gross and the fee were, whether a claim may still be filed, and how
to freeze the money. The freeze is the part that must not be skipped: filing
clears whatever would otherwise release or pay out, exactly as the counseling
claim route clears `autoReleaseAt`.

Resolution R4 stands: the shop goes straight to staff with no party-to-party
stage, because MyVow is the seller on most shop lines and a party-to-party
negotiation with MyVow is just a support request.

---

## Phase C: add-ons, conduct, and the ranking link

### Task C1: Add-ons

**Files:**
- Modify: `prisma/schema.prisma` (`OrderAddOn` as a child row on the existing order and booking models)
- Create: `src/lib/addons/addons.ts`, the buyer request flow, the seller decision flow, checkout for a paid add-on
- Test: a unit suite for the rules, an integration suite for the purchase

The rules (M8, D12): a buyer asks for an add-on on work already started; the
seller decides free or paid and names the price; the buyer accepts or declines;
a paid add-on is a purchase on the parent order, inherits its custody and
clearing, and is refundable on the same terms as the work it extends. Scope
that grew after the work began is an add-on, and section 5 of the refund policy
gives no refund for it -- so this task is what makes that rule fair rather than
a trap.

### Task C2: The conduct track

**Files:**
- Create: `src/lib/moderation/conduct.ts`, the report route, the moderation queue
- Modify: `src/app/(main)/terms/page.tsx` (the full conduct list, and that it cannot move money)
- Test: a unit suite, a route test, and **one test that asserts no money path
  reads a conduct record** (grep-style: no import of `@/lib/moderation/*` from
  `src/lib/money/`, `src/lib/escrow/` or `src/lib/disputes/`)

Warnings, restrictions and removal, applied by a named human, on the AI
moderation surface the Covenant community already runs. No automated money
penalty, ever (M3, A3). That last test is the one that keeps the two tracks
apart as the code grows.

### Task C3: The refund-rate link into ranking

**Files:**
- Modify: `src/lib/coach-ranking.ts`
- Test: extend its existing suite

D14: a low refund rate improves visibility. Extend the existing ranking; do not
build a parallel one. Pin the obvious gaming case: a coach with one sale and no
refunds does not outrank a coach with two hundred sales and two refunds, so the
rate needs a volume floor before it counts.

---

## Final verification

- [ ] `npm run test:db:reset && npm test` -- compare against the known-failing
      list in Global Constraints; nothing new may fail.
- [ ] `npm run typecheck` -- the pre-existing
      `coach/provider-dashboard/settings/store` error is the only allowed
      failure.
- [ ] `npx eslint src --ext .ts,.tsx --max-warnings 0`.
- [ ] Plain ASCII across every new file.
- [ ] Every new env accessor added to `.env.example` with its default and range.
- [ ] The refund policy page still agrees with the code: run
      `__tests__/refund-policy-page.test.tsx`, and update the page in the same
      commit as any policy figure that moves.

## Owner-owned steps after this plan

- Legal review of the rewritten refund policy page and the conduct list in the
  terms, particularly the transaction-fee retention and the supersession of the
  14-day promise.
- `MONEY_REFUND_POLICY_EFFECTIVE_AT`, if 1 November 2026 is not the date they
  want, set before that date passes.
- The 30-day notice to active subscribers that the policy page's section 19
  promises.
- Branch protection on the GitHub remote, without which `CODEOWNERS` enforces
  nothing.
- Counsel on state money-transmitter exposure for funds held in the platform
  balance.
