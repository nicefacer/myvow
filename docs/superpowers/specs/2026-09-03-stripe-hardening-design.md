# Stripe Hardening and Payment-Kind Routing

**Date:** 2026-09-03
**Status:** Approved, ready for implementation planning
**Scope:** Spec 1 of 3. Payments only. No infrastructure changes.

Sequenced ahead of Spec 2 (Azure Key Vault + envelope encryption) and Spec 3
(de-Vercel, Contabo deployment) because it has no external dependencies — it
cannot stall waiting on an Azure subscription or a provisioned host.

## Problem

Four defects: one privacy harm to users, two silent-failure paths in money
movement, and one that stops the counseling marketplace working at all.

The fourth was found while planning this work, after the design below was
first drafted. It is the reason this spec grew a Connect-sync component.

### 1. Counselor free text reaches Stripe

Four call sites pass a counselor-authored string into `product_data.name`:

| Call site | Value |
| --- | --- |
| `src/app/api/counseling/booking/route.ts:109` | `service.title` |
| `src/app/api/counseling/packages/route.ts:58` | `` `${service.title} (N sessions)` `` |
| `src/app/api/counseling/quotes/[quoteId]/accept/route.ts:74` | `quote.title` |
| `src/app/api/counseling/retainers/route.ts:75` | `service.title` |

Counselors write these titles themselves. Nothing constrains them from reading
"Infidelity Recovery Intensive" or "Separation and Divorce Mediation".

That string surfaces in three places. Being precise about which matters,
because the fixes differ:

- **The Stripe receipt email.** This is the actual harm. A receipt naming the
  nature of the counseling arrives in an inbox that, on a platform for couples
  in crisis, is frequently shared with the other spouse.
- **Stripe's retained record.** Stripe does not sign a BAA. Treatment-
  descriptive text on a charge object is a disclosure of PHI to a vendor
  outside any business-associate relationship.
- **The checkout page.** Acceptable. The client is actively booking and already
  knows what they selected.

The card statement is *not* currently leaking titles — a common misreading.
Since 15 November 2024 Stripe composes the card descriptor from the account
prefix plus `statement_descriptor_suffix`, and this codebase sets neither. So
the descriptor is whatever the Stripe dashboard holds: not leaking service
titles, but uncontrolled, and a legal entity name can itself be revealing.
Worth pinning deliberately rather than inheriting.

### 2. `metadata.type` is an unchecked string shared by producer and consumer

`stripe-gateway.ts` writes `'counseling_escrow'`. `webhooks/stripe/route.ts`
matches `'counseling_escrow'`. The two are independent string literals with
nothing tying them together.

The webhook's `switch (event.type)` has **no `default:` branch**, and the
`metadata.type` comparisons inside `checkout.session.completed` are a chain of
independent `if` statements with no final `else`. A new payment kind whose
metadata string is misspelled produces: a successful charge, no escrow, no
error, no log line. The client is billed and the counselor is never scheduled
to be paid.

This is the quiet failure mode of the whole payment subsystem — the same class
of problem the escrow release path already guards against explicitly, and
which its own comments call out as worth guarding.

### 3. Platform revenue is already mislabelled as counselor revenue

Not a hypothetical. This ships today.

Two subscription flows share one adapter method:

- `src/lib/training/subscription.ts:53` — `createSubscriptionCheckout`,
  $149/yr professional training. **Company money.**
- `src/lib/pricing/retainer-ledger.ts:70` — `createSubscriptionCheckout`,
  monthly counseling retainer. **Counselor money**, minus platform fee.

`createSubscriptionCheckout` at `stripe-gateway.ts:103` **hardcodes** the
metadata for both:

```ts
metadata: { type: 'counseling_retainer', subscriptionRecordId: req.subscriptionRecordId },
```

So a training subscription reaches Stripe tagged `counseling_retainer`, with a
`subscriptionRecordId` that is a `TrainingSubscription` id. The consequences,
in order:

1. `checkout.session.completed` takes the `counseling_retainer` branch and runs
   `retainerSubscription.updateMany({ where: { id: <a training id> } })`.
   `updateMany` matches zero rows and **throws nothing**.
2. `TrainingSubscription.stripeSubscriptionId` therefore keeps its placeholder
   `pending_<uuid>` value permanently.
3. `cancelTrainingSubscription` at `subscription.ts:84` passes that placeholder
   to `cancelSubscriptionAtPeriodEnd`, which hands `pending_<uuid>` to Stripe.
   **A counselor cannot cancel their training subscription.**

Step 3 is a ROSCA problem, not merely a defect: the same file's comment states
that cancellation must be at least as easy as signing up. It currently is not
possible at all.

The money itself does not currently go astray. `invoice.payment_succeeded`
calls `openRetainerPeriod`, which looks up `RetainerSubscription` by Stripe
subscription id, finds nothing, and returns `null` — so no escrow opens and no
counselor is paid the platform's training revenue. That is the right outcome
reached by the wrong means: it holds because a lookup misses, not because
anything declares training to be platform money. A future edit that made the
lookup succeed would move company revenue into a counselor payout.

The inverse failure is equally reachable: a booking whose metadata is mistyped
never opens an escrow, so funds settle to the platform balance and are never
transferred. The counselor is simply not paid, and nothing reports it.

### 4. `payoutsEnabled` is never written, so no booking can succeed

Found while planning. This is a total functional blocker, not a subtle defect.

`Counselor.payoutsEnabled` is declared `Boolean @default(false)`
(`schema.prisma:1786`) and is **read in four places and written in none** —
not in `src/`, not in `scripts/`, not in any seed or migration beyond the
column default:

| Reader | Behaviour when false |
| --- | --- |
| `escrow/ledger.ts:104` (`createBooking`) | throws |
| `pricing/package-ledger.ts:35` (`createPackagePurchase`) | throws |
| `pricing/retainer-ledger.ts:48` (`openRetainer`) | throws |
| `analytics/readable.ts:123` | read-only, reports the stale value |

Every counselor row therefore holds `payoutsEnabled = false` permanently, and
every path that takes money raises `'Counselor has not completed payout
onboarding'`. **The counseling marketplace cannot accept a single booking.**

The cause is the same one behind the orphaned `isPayoutReady`: nothing syncs
Connect account state back from Stripe. `counselor/connect/onboard/route.ts`
creates the Express account, stores `stripeConnectAccountId`, and returns a
hosted onboarding link — then the flow ends. Stripe signals completion by
firing `account.updated`, and the webhook has no branch for it. `stripeOnboardedAt`
is likewise never set.

This is fixed here rather than deferred because §5's release-time guard is
meaningless while the flag it complements is permanently false, and because a
marketplace that cannot take a booking is not a hardening problem.

### Also found, not fixed here

- `src/app/api/stripe/checkout/route.ts` is a **stub**. The real
  `stripe.checkout.sessions.create` call is commented out and the route returns
  a redirect to `/payment-mock-redirect`. The STANDER/MIRACLE chat subscription
  is not wired to Stripe. Out of scope; recorded so it is not mistaken for
  working.
- `src/lib/training/subscription.ts:6` constructs `new PrismaClient()` rather
  than importing the shared singleton from `@/lib/prisma`, opening a second
  connection pool.
- `isPayoutReady()` is defined on the interface, the Stripe adapter, the fake
  and the test double, and **called from nowhere**. Fixed here (§5), together
  with the flag it was meant to complement (§4).

## Design

### The constraint that shapes everything

**Nothing counselor-authored reaches Stripe, and every payment kind declares
where its money settles.**

Both enforced by construction rather than by review: one registry, read by both
the producer and the consumer, with tests that fail if a kind is added without
a settlement destination or if free text can reach a descriptor.

### 1. `src/lib/escrow/payment-kinds.ts` — the registry

One table, one source of truth. Pure: no database, no environment, no network,
in the manner of `money.ts`.

```ts
export type Settlement = 'PLATFORM' | 'COUNSELOR'

export interface PaymentKindSpec {
  /** The string written to and read from Stripe metadata. */
  metadataType: string
  /** Shown on checkout, receipts and Stripe's records. Never free text. */
  label: string
  /** Appended to the account descriptor prefix on card statements. */
  statementSuffix: string
  /** Where the money belongs once settled. */
  settlement: Settlement
}

export const PAYMENT_KINDS = {
  counseling_session:  { metadataType: 'counseling_escrow',   label: 'MyVow session',   statementSuffix: 'SESSION',  settlement: 'COUNSELOR' },
  counseling_package:  { metadataType: 'counseling_package',  label: 'MyVow sessions',  statementSuffix: 'SESSIONS', settlement: 'COUNSELOR' },
  counseling_retainer: { metadataType: 'counseling_retainer', label: 'MyVow monthly',   statementSuffix: 'MONTHLY',  settlement: 'COUNSELOR' },
  provider_training:   { metadataType: 'provider_training',   label: 'MyVow training',  statementSuffix: 'TRAINING', settlement: 'PLATFORM'  },
  course_enrollment:   { metadataType: 'course_enrollment',   label: 'MyVow course',    statementSuffix: 'COURSE',   settlement: 'PLATFORM'  },
  shop_order:          { metadataType: 'shop',                label: 'MyVow order',     statementSuffix: 'SHOP',     settlement: 'PLATFORM'  },
} as const satisfies Record<string, PaymentKindSpec>

export type PaymentKind = keyof typeof PAYMENT_KINDS

/** Reverse lookup for the webhook. Returns null for anything unrecognised. */
export function kindFromMetadataType(value: string | undefined): PaymentKind | null
```

`metadataType` values are kept at their **current** strings wherever a correct
current string exists, rather than renamed to match the new keys. Renaming
would strand any checkout session already in flight when the change deploys:
the session carries the old string, and the webhook fires after the deploy.
Pre-launch this is a small risk, but there is no benefit to justify taking it.

`provider_training` is the one exception, and necessarily so — its current
string is `counseling_retainer`, which is the defect in §3. It gets a new
metadata type and a new webhook branch. Safe to introduce because the census
run on 2026-09-03 found no live subscriptions, and because the existing branch
already matches zero rows for training, so nothing that works today breaks.

`label` deliberately omits the session count for packages. "MyVow sessions" and
"MyVow sessions (6)" differ only in a number that says nothing about anyone's
marriage, but the invariant is easier to state and test when *no* per-purchase
value is interpolated at all. The count is on MyVow's own success page.

### 2. Descriptors flow through the gateway

`CheckoutRequest` and the subscription request gain a `kind: PaymentKind` and
drop `productName`. The adapter derives label and suffix from the registry, so
a caller cannot supply either.

In `stripe-gateway.ts`, `mode: 'payment'` sessions gain:

```ts
payment_intent_data: {
  statement_descriptor_suffix: spec.statementSuffix,
  description: spec.label,
},
```

**A limitation to state rather than paper over:** subscription-mode sessions do
not accept `payment_intent_data`. A subscription's card descriptor derives from
the price and the account, so for retainers and training the neutral *product
name* is what carries. That is sufficient — the product name is already neutral
under this design — but it means the two modes are protected by different
mechanisms, and the file should say so where a reader will find it.

`statementSuffix` values are validated at module load: Stripe restricts the
descriptor charset (no `<`, `>`, `\`, `"`, `'`, `*`) and caps the composed
prefix-plus-suffix at 22 characters. A suffix that would compose to something
invalid is a deploy-time failure, not a decline at the moment a client pays.

### 3. The webhook reads the same registry

`checkout.session.completed` resolves `kindFromMetadataType(session.metadata?.type)`
once, then switches on the resolved kind. Three changes of substance:

- **An unrecognised or absent metadata type is logged as an error**, not
  ignored. A charge that matches no branch is money taken with nothing
  recorded, and it must be loud.
- The switch is exhaustive over `PaymentKind`, so adding a kind without
  handling it fails `tsc --noEmit` rather than failing in production.
- **A new `provider_training` branch** writes the real Stripe subscription id
  onto `TrainingSubscription`, which is what §3 shows never happens today. This
  is what makes `cancelTrainingSubscription` work at all.

`invoice.payment_succeeded` is deliberately left as it is. It calls
`openRetainerPeriod` for every paid invoice, and that function's own lookup —
`RetainerSubscription` by Stripe subscription id — is what stops a non-retainer
invoice opening an escrow.

An earlier draft of this design added a metadata-type guard above that call and
described it as defence in depth. It was removed before implementation, because
it could not have worked: `invoice.subscription` arrives as a string id unless
explicitly expanded, so the guard would have read `undefined` metadata on
essentially every invoice and fallen straight through. A check that cannot fire
is worse than no check — it reads as protection that is not there, and it would
have needed either an extra Stripe call to expand the subscription or a local
lookup duplicating exactly what `openRetainerPeriod` already does.

The real protection is therefore the lookup, and after §3 separates the
metadata types a training invoice no longer claims to be a retainer in the
first place. Stated here so the absence is understood as a decision rather than
an oversight.

### 4. Connect account state sync

The missing half of §4's problem. Two writers, because one is not enough:

**`account.updated` webhook branch.** Stripe fires this whenever a connected
account's capabilities change — onboarding completed, requirements satisfied,
or a previously good account restricted. The handler maps
`charges_enabled && payouts_enabled` onto `Counselor.payoutsEnabled`, and
stamps `stripeOnboardedAt` the first time it turns true. Matched on
`stripeConnectAccountId`, which is already unique.

Note this branch must tolerate accounts it does not recognise: the same Stripe
account can serve other integrations, and an unmatched `account.updated` is
normal, not an error. It is logged at debug level and ignored — deliberately
unlike the unknown-`metadata.type` case in §3, where an unmatched *payment* is
money with no home.

**Reconciliation on the onboarding return.** Webhooks can be delayed or missed,
and a counselor who has just finished Stripe's flow will be looking at a
dashboard that still says they cannot be paid. The `?onboarding=done` return
triggers one `isPayoutReady` call and writes the same fields. Same logic, two
triggers, so neither a dropped webhook nor an abandoned redirect leaves the
flag wrong indefinitely.

Both writers funnel through one function, `syncConnectAccountState`, so the
mapping from Stripe's flags to MyVow's column is stated once.

### 5. The payout-ready guard

`releaseEscrow` calls `gateway.isPayoutReady(connectAccountId)` before
`transferToCounselor`. Not ready — a counselor who began Express onboarding and
abandoned it, or whose account was later restricted — leaves the escrow `HELD`,
writes no `gatewayTransferRef`, and throws so the cron counts it under `failed`.

Placement matters and is the subtle part. The check goes **before** the
compare-and-swap claim at `ledger.ts:253`, not after. After the claim the row
is already `RELEASED`; refusing to transfer at that point produces exactly the
stranded state the existing comment warns about — `RELEASED` with a null
transfer ref, needing manual chasing. Checking first means an unready counselor
leaves the escrow untouched and genuinely retryable on the next cron pass.

This does add a Stripe API call to the release path. Acceptable: releases run
hourly in batches of at most 200, and the alternative is a stranded row.

### 6. Call sites

The four routes stop passing titles and pass a `kind` instead. `service.title`
and `quote.title` continue to be stored in MyVow's own tables and render on the
authenticated success page, so the client loses no information — it simply
arrives from MyVow rather than from Stripe.

## Testing

Extends the existing `escrow-*` jest suites; no new harness.

**`__tests__/payment-kinds.test.ts`** (new)
- Every `PaymentKind` has a non-empty label, suffix and settlement.
- Every `metadataType` is unique — a collision would route two kinds to one branch.
- Every `statementSuffix` satisfies Stripe's charset and the 22-character composed cap.
- `kindFromMetadataType` round-trips every kind and returns `null` for unknown input.
- **The invariant test:** every kind's settlement is exactly `'PLATFORM'` or
  `'COUNSELOR'`, and the counselor set is exactly the three counseling kinds.
  Adding a kind without classifying it fails.

**`__tests__/escrow-gateway.test.ts`** (extended)
- `FakeGateway` records the label it was given; asserts a counselor-authored
  title passed anywhere upstream never appears in what reaches the gateway.
- Feeding a title containing `<script>`, a 500-character string, and a
  newline still yields a valid registry label.

**`__tests__/escrow-lifecycle.integration.test.ts`** (extended)
- `isPayoutReady: false` ⇒ escrow remains `HELD`, `transfers` is empty, no
  `gatewayTransferRef`, and the call throws.
- `isPayoutReady: true` ⇒ unchanged existing behaviour.
- A `PLATFORM`-settlement kind never reaches `transferToCounselor`.

**`__tests__/stripe-webhook.test.ts`** (new)
- A known `metadata.type` dispatches to its branch.
- An unknown `metadata.type` logs an error and returns 200 — Stripe must not be
  told to retry a payload no version of the code will ever handle, but the
  operator must find out.
- Absent metadata is handled without throwing.

**`__tests__/connect-sync.test.ts` + `__tests__/connect-sync.integration.test.ts`** (new — the §4 regression)
- `charges_enabled && payouts_enabled` ⇒ `payoutsEnabled` true and
  `stripeOnboardedAt` stamped.
- Either flag false ⇒ `payoutsEnabled` false. A restricted account must be able
  to go back to false, not only forward to true.
- `stripeOnboardedAt` is stamped once and not overwritten on a later sync, so
  it records when onboarding first completed rather than the last webhook.
- An `account.updated` for an unknown `stripeConnectAccountId` is ignored
  without throwing.
- **The blocker regression:** a counselor who has completed onboarding can
  reach `createBooking` without `'Counselor has not completed payout
  onboarding'`. This is the assertion that fails against today's code.

**`__tests__/training-subscription.integration.test.ts`** (new — the §3 regression)
- A training checkout carries `metadataType: 'provider_training'`, **not**
  `'counseling_retainer'`. This is the assertion that would have caught the
  live bug.
- The `provider_training` webhook branch writes the real Stripe subscription id
  onto `TrainingSubscription`, replacing the `pending_<uuid>` placeholder.
- `cancelTrainingSubscription` then reaches the gateway with a real Stripe id,
  never a placeholder — a `pending_` prefix arriving at the gateway fails the
  test.
- A training subscription never reaches a counselor payout. Covered
  structurally rather than by simulating an invoice: the registry test pins
  `provider_training` to `PLATFORM` settlement, and `openRetainerPeriod`'s
  existing lookup returns `null` for any subscription id with no
  `RetainerSubscription` row. Noted because the earlier draft proposed a
  metadata guard here, and that guard was removed as unworkable — see the
  design section on `invoice.payment_succeeded`.

## Out of scope

Wiring the STANDER/MIRACLE subscription to real Stripe; the duplicate
`PrismaClient` in `training/subscription.ts`; migrating from the 2023-10-16 API
version; any Connect account or live-mode verification, which this repo has no
credentials for. `stripe-gateway.ts` remains unverified against a live account
and its existing warning comment stands.

## Consequences

The Stripe Checkout page will read "MyVow session" rather than the counselor's
service title. This is a deliberate trade: a slightly less descriptive checkout
page against Stripe never holding a description of anyone's marriage. The
descriptive title is one click away on MyVow's own page.

**Counselor payout routing is unchanged.** Worth stating plainly, because the
registry touches payment code: settlement has always been determined by the
escrow row's `counselorId` and its resolved `stripeConnectAccountId`, never by
any display string. Genericizing a label cannot move money. This spec does not
alter that path — it makes the existing guarantee explicit and testable, and
closes the silent branch where a mistyped metadata string would have bypassed
it unnoticed.

**Training subscription routing does change**, because it is currently wrong.
Training moves from `counseling_retainer` metadata to `provider_training`, and
gains a webhook branch that records its Stripe subscription id. Two behaviours
change as a result: the placeholder id is replaced with a real one, and
cancellation starts working. Nothing that functions today stops functioning —
the branch being left behind matches zero rows.

**The registry is the durable part.** After this, adding a payment kind
requires declaring where its money settles, and forgetting to handle it is a
compile error rather than a silent charge. The §3 defect was possible because
one hardcoded string served two revenue types; that shape is removed, not
patched.
