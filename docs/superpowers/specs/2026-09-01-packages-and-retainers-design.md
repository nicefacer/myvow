# Session Packages & Monthly Retainers

**Date:** 2026-09-01
**Status:** Approved, ready for implementation planning
**Scope:** Subsystem C2b. Depends on C (escrow) and C2a (pricing), both merged.

## Problem

Counselors can sell one session at a time. They cannot sell a course of six, or an ongoing monthly arrangement — the two structures most counseling practices actually run on. C2a deferred both because each appeared to require changes to the escrow state machine.

They do not. That is the central finding of this design.

## Design decisions

**1. A package is N ordinary escrows, not one escrow released in parts.**

The obvious approach — one escrow accumulating `releasedCents` through a new `PARTIALLY_RELEASED` state — was rejected. It requires new states and edges, and `DisputeClaim.escrowId` is unique, so a client unhappy with session 3 of 6 would have nowhere to file a claim without freezing the entire package.

One payment creating N escrow rows gives every session the full existing lifecycle independently: its own completion window, its own dispute path, its own refund. Session 3 can be disputed while 1–2 stay released and 4–6 stay held.

**2. A retainer period is an ordinary escrow too.**

Setting `counselorCompletedAt = periodEnd` and `autoReleaseAt = periodEnd` when the period's escrow is created makes the existing `shouldAutoRelease` fire precisely at period end, and makes `canFileClaim` true for the whole period. The client gets the entire month to raise a concern; the counselor is paid in arrears without anyone pressing a button.

**Consequence of 1 and 2: `EscrowStatus` gains no value and the state machine gains no edge.** A test asserts this.

**3. Unused sessions never expire and are refundable on request.**

Several states treat prepaid service contracts as carrying cancellation rights, and holding money for counseling that was never delivered — taken from people in marital crisis — is both a consumer-protection exposure and the kind of term that ends church partnerships. Mechanically this is the existing `refundEscrow` applied to the still-held rows.

**4. ROSCA consent evidence is snapshotted as text, not referenced.**

`DisclosureDocument` and `ServiceScopeAgreement` both use a versioned-and-hashed table. A third would be the same pattern again, and for ROSCA the obligation is to prove what *this* customer saw — so the exact text is stored on their own subscription row, alongside its hash, timestamp, IP and user agent. That is more direct evidence and one fewer table.

Three variations on versioned-and-hashed now exist. They are deliberately not refactored into one: that would churn merged, tested code across three subsystems for no behavioural change. A fourth is the signal to reconsider.

**5. Refunds resolve to the real gateway reference.**

Child escrows carry a synthetic `gatewayPaymentRef` of `<realRef>#<index>` so the unique constraint holds. A refund against that would not resolve at Stripe, so `EscrowTransaction` gains `gatewaySourceRef` and `refundEscrow` uses `gatewaySourceRef ?? gatewayPaymentRef`.

## Architecture

### Packages

```
Client buys a 6-session package
        │
        ▼
PackagePurchase (PENDING_PAYMENT)  ── holds the real Stripe reference
        │
        ▼   one hosted Checkout, one charge
webhook ──▶ PackagePurchase ACTIVE
        │
        ▼   six EscrowTransaction rows, HELD
   #1 ──▶ counselor delivers ──▶ 72h ──▶ RELEASED
   #2 ──▶ counselor delivers ──▶ 72h ──▶ RELEASED
   #3 ──▶ counselor delivers ──▶ client disputes ──▶ DISPUTED
   #4 #5 #6 ── still HELD, refundable on request
```

`CoachService.pricingModel` gains `PACKAGE`, with `packageSessionCount`. `priceCents` is the total for the whole package.

**`PackagePurchase`**: `subjectId`, `counselorId`, `serviceId`, `sessionCount`, `totalCents`, `currency`, `gatewayPaymentRef` (unique, the real one), `status` (`PENDING_PAYMENT` / `ACTIVE` / `FULLY_DRAWN` / `REFUNDED`).

**`EscrowTransaction`** gains `packagePurchaseId`, `packageSessionIndex`, `gatewaySourceRef`.

**Split arithmetic**: `floor(total / N)` per session with the **last session absorbing the remainder**, so the parts sum to exactly what was charged. Same discipline as `splitFee`, and tested the same exhaustive way.

### Retainers

```
Client subscribes
        │
        ▼   ROSCA disclosure shown BEFORE the payment field
        │   separate affirmative consent captured and snapshotted
        ▼
Stripe subscription ──▶ invoice.paid ──▶ escrow for that period
        │                                counselorCompletedAt = periodEnd
        │                                autoReleaseAt       = periodEnd
        │
        ├── client may dispute at any point during the period
        └── existing cron auto-releases at period end
```

**`RetainerSubscription`**: `subjectId`, `counselorId`, `serviceId`, `monthlyPriceCents`, `currency`, `stripeSubscriptionId` (unique), `status` (`ACTIVE` / `CANCELED` / `PAST_DUE`), `currentPeriodStart`, `currentPeriodEnd`, `canceledAt`, `cancelEffectiveAt`, plus the consent evidence: `consentTermsText`, `consentTermsHash`, `consentedAt`, `consentIpAddress`, `consentUserAgent`.

`CoachService.pricingModel` gains `RETAINER`, with `priceCents` as the monthly amount.

### ROSCA compliance

Four obligations, each with a concrete implementation:

| Obligation | Implementation |
| --- | --- |
| Material terms disclosed clearly **before** billing information is collected | The disclosure block renders above the subscribe control; the control is disabled until it has been acknowledged |
| Express informed consent, separate from other agreements | Its own checkbox, wording only about automatic renewal, never bundled with terms of service |
| Consent recorded as evidence | Exact text, SHA-256 hash, timestamp, IP and user agent stored on the subscription row |
| Cancellation at least as easy as signup | One endpoint, one call, no retention interstitial, no confirmation chain. Effective at period end, because the period is paid for |

Renewal reminders are not built. California's ARL requires them for terms of a year or more and for trials that convert; a month-to-month retainer with no trial falls outside that. Noted so the decision is deliberate rather than an oversight.

## Failure modes

| Failure | Behaviour |
| --- | --- |
| Package payment never confirms | `PackagePurchase` stays `PENDING_PAYMENT` and no escrow rows exist. Nothing to reconcile. |
| Webhook delivered twice for a package | Child creation is guarded on `packagePurchaseId` already having rows; a redelivery creates none. |
| Client requests a refund mid-package | Every still-held, undelivered child refunds at 100%. Delivered sessions are untouched. |
| Counselor tries to deliver a seventh session | No seventh escrow row exists; the completion call 404s. |
| Retainer invoice fails | Stripe marks the subscription past due; no escrow is created for an unpaid period. |
| Client cancels mid-period | `cancelEffectiveAt = currentPeriodEnd`. The current period's escrow still auto-releases; no further invoice is raised. |
| Client disputes a retainer period | Ordinary `DISPUTED` transition; auto-release freezes exactly as for any other escrow. |
| Consent snapshot missing or hash-mismatched | The subscription cannot be created. Without the evidence there is no defensible consent. |

## Testing

- **Package split**: exhaustively across totals and session counts, the parts always sum to the total and the last absorbs the remainder.
- **Named test**: a retainer escrow is disputable throughout its period and auto-releases at period end, exercised against the existing `canFileClaim` and `shouldAutoRelease` with no modification to either.
- **Named boundary test**: `EscrowStatus` has exactly seven values, and the legal-transition table is unchanged. This is the promise C2b was split out to keep.
- Consent evidence: a subscription cannot be created without a non-empty snapshot whose hash matches.
- Cancellation: reachable in one call; sets `cancelEffectiveAt` to period end, never earlier.
- Refund of unused sessions leaves delivered and disputed rows alone.
- Route authorisation: only the purchasing client may refund their package; only the subscribing client may cancel their retainer; only the counselor may mark a session delivered.

## Migration sequence

One migration, `add_packages_and_retainers`: `package_purchases`, `retainer_subscriptions`; `coach_services` gains `packageSessionCount`; `escrow_transactions` gains `packagePurchaseId`, `packageSessionIndex`, `gatewaySourceRef`; `PricingModel` gains `PACKAGE` and `RETAINER`; new enums `PackagePurchaseStatus`, `RetainerStatus`.

`npm run db:check` must pass afterwards.

## Dependencies the implementer cannot create

Stripe credentials with Connect and Subscriptions enabled. As with C1, everything on the near side of the gateway adapter is testable; the Stripe calls themselves are not, and the implementation must say so rather than implying verification that did not happen.
