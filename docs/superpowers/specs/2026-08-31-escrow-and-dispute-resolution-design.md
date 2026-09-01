# Escrow, Scope Agreements & Dispute Resolution

**Date:** 2026-08-31
**Status:** Approved, ready for implementation planning
**Scope:** Subsystem C of the seven-part programme. Depends on A and B (merged).

## Problem

The counselor marketplace has profiles, services and prices, but no way to take money. Building that badly is how a marketplace acquires a money-transmitter licensing problem, an untracked chargeback hole, and a refund process it cannot defend.

Two further requirements shape the design. Counselors must be held to a high standard, and the specific failure to prevent is a counselor accepting work they know they cannot deliver well. And disputes must be triaged by MyVow's AI but finalised by a human.

## Non-goals

Counselor-set pricing tools and counselor-scoped discount codes are subsystem C2 and get their own spec; the escrow row carries a `discountCents` column so C2 needs no migration against a populated financial table. Courses, church tenancy, provider training and data residency are D through G. Flutterwave and Paystack adapters are not written — the schema accommodates them, only Stripe is implemented.

## Design decisions

Seven decisions, each recorded with its reason. Four depart from the originating brief.

**1. Capture immediately, transfer on release.** Stripe manual capture (authorise now, capture later) is the literal "hold", but authorisations expire in roughly seven days and a booking made three weeks out would die first. Funds are captured into the platform's Stripe balance and transferred to the counselor's connected account on release.

**2. The platform never takes custody.** Held funds sit in a Stripe balance, not a MyVow bank account, and Stripe remains the licensed party. Escrow must never write to the existing `Wallet` model: a counselor balance accruing there would be MyVow holding other people's money, which triggers state money-transmitter licensing.

**3. Keyed on `subjectId`, not `userId`.** The originating brief's `escrow_transactions.user_id` alongside `counselor_id` would have re-linked identity to clinical engagement, undoing migration `20260831120000`. The one deliberate exception is `DisputeClaim.resolvedByUserId`: accountability for a money decision has to name a person.

**4. Integer minor units.** `CoachProfile.startingRate` and `CoachService.price` are `Decimal(10,2)`; `Counselor.hourlyRateCents` is `Int`. New money follows the cents convention. Decimal money plus foreign exchange invites rounding drift, and a financial ledger is the wrong place to discover it.

**5. Prevention over friction.** The brief's objective was reducing refunds. A system designed to minimise refunds, aimed at consumers in marital crisis, is the fact pattern FTC Act §5 and state UDAP statutes exist for, and friction at the refund gate is indefensible. The objective is restated as reducing *disputes*, addressed where the brief's own diagnosis points: a counselor taking work they cannot deliver is a matching failure, fixed before payment by a written scope agreement, not after payment by adjudication.

**6. The dispute AI never reads counseling content.** It sees the service description, the scope agreement, the claim, the counselor's reply, timing metadata and dispute history. It does not see what was said in counseling. Feeding a therapy transcript to an automated adjudicator would breach the disclosure the client acknowledged 72 hours earlier.

**7. The AI proposes no figure.** It produces a structured brief; a named human decides. A recommended amount anchors reviewers hard enough that "human finalises" becomes rubber-stamping, and it would make a model change silently shift refund outcomes across counselors' incomes.

## Architecture

```
Client books
  │
  ▼
scope agreement shown and accepted ──▶ hash snapshotted onto escrow row
  │
  ▼
Stripe hosted Checkout ──▶ funds captured to PLATFORM Stripe balance
  │                          (no card data touches MyVow)
  ▼
webhook ──▶ EscrowTransaction: PENDING_PAYMENT ──▶ HELD
  │
  ▼
counselor marks delivered ──▶ autoReleaseAt = now + 72h
  │
  ├── client confirms (+ feedback) ──▶ both complete ──▶ RELEASED (Transfer)
  ├── window elapses ────────────────────────────────▶ RELEASED (Transfer)
  └── client files claim ──▶ DISPUTED, autoReleaseAt frozen
         │
         ├─▶ counselor reply window (48h)
         ├─▶ AI triage: structured brief, no figure
         └─▶ human back-office decision
                ├─▶ no refund      ──▶ RELEASED
                ├─▶ partial refund ──▶ PARTIALLY_REFUNDED, remainder transferred
                └─▶ full refund    ──▶ REFUNDED (+ rematch offer on SCOPE_FAILURE)
```

Every transition writes an append-only `EscrowAuditTrail` row.

### State machine

| From | To | Trigger |
| --- | --- | --- |
| — | `PENDING_PAYMENT` | checkout session created |
| `PENDING_PAYMENT` | `HELD` | `checkout.session.completed` webhook |
| `HELD` | `RELEASED` | both parties complete, or counselor complete + window elapsed |
| `HELD` | `DISPUTED` | client files a claim inside the window |
| `HELD` | `REFUNDED` | admin refund |
| `DISPUTED` | `RELEASED` | resolved, no refund |
| `DISPUTED` | `PARTIALLY_REFUNDED` | resolved, partial |
| `DISPUTED` | `REFUNDED` | resolved, full |
| `RELEASED` / `PARTIALLY_REFUNDED` | `CHARGED_BACK` | `charge.dispute.created` webhook |

Every other transition is rejected. A single `assertTransition()` table is the only place transitions are permitted, so no route can invent one.

`DISPUTED` freezes `autoReleaseAt`. Without that, a claim filed at hour 71 would be overtaken by auto-release and the money would be gone before anyone read it.

`CHARGED_BACK` is reachable from a released escrow because chargeback rights cannot be contracted away — card network rules allow roughly 120 days regardless of platform terms. Without the state, a chargeback after payout is an untracked loss that surfaces as a reconciliation hole.

### Data

**`PlatformFeeSetting`** — versioned like `DisclosureDocument`, never edited: `feeBps`, `effectiveFrom`, `retiredAt`, `changedByUserId`, `note`. The admin page inserts and retires. Answers "what was our rate in March, and who changed it". Seeded at `1700` (17%).

**`Counselor`** gains `stripeConnectAccountId` (unique), `stripeOnboardedAt`, `payoutsEnabled`, `platformFeeBpsOverride`. `payoutsEnabled = false` blocks booking — taking money you cannot pay out is worse than refusing the sale.

**`ServiceScopeAgreement`** — hangs off `CoachService`. `includedDeliverables`, `exclusions`, `version`, `contentHash`, `effectiveFrom`, `retiredAt`. Same versioned-and-hashed pattern as `DisclosureDocument`, reused rather than reinvented. A counselor cannot rewrite the deliverable after a client complains about it.

**`EscrowTransaction`** — `subjectId`, `counselorId`, `counselingSessionId?`, `serviceId?`; `scopeAgreementId` and `scopeContentHash` snapshotted at booking; `sourceCurrency`, `targetCurrency`, `grossAmountSourceCents`, `grossAmountTargetCents`, `exchangeRateApplied Decimal(18,8)`; `discountCents` (reserved for C2); `platformFeeBps`, `platformTakeCents`, `counselorPayoutCents` — all frozen at creation; `paymentGateway`, `gatewayPaymentRef` (unique), `gatewayTransferRef?`, `gatewayRefundRef?`; `status`; `counselorCompletedAt?`, `clientCompletedAt?`, `autoReleaseAt?`, `releasedAt?`, `refundedAt?`, `refundedCents`.

**`EscrowAuditTrail`** — append-only, enforced by the same Postgres trigger pattern as `engagement_consents`. `previousStatus`, `newStatus`, `triggeredByAction`, `actorClass` (`SYSTEM` / `CLIENT` / `COUNSELOR` / `ADMIN`), `recordedAt`. An actor *class* rather than a user id, keeping the decoupling intact in the financial record.

**`SessionFeedback`** — one write path, lane-split destination. `escrowId`, `providerTypeAtFeedback`, `rating`, encrypted `body`, `isPublishable`, `publishedTestimonialId?`. Pastoral feedback may be published into the existing `CoachTestimonial` with its `authorLabel`; clinical feedback is stored unpublished and unattributed and is never displayed.

**`DisputeClaim`** — `escrowId` (unique: one open claim per escrow), `claimType`, `requestedRefundBps`, encrypted `clientStatement`, encrypted `counselorResponse?`, `counselorReplyDueAt`, `status`, `resolvedByUserId?`, `resolutionRefundBps?`, encrypted `resolutionNote?`, `resolvedAt?`, `rematchOffered`.

Both statements are encrypted at rest via `encryptToBytes`. A client explaining why counseling fell short will describe the counseling, so these columns hold the same class of material as `CounselingMessage` and get the same treatment.

**`DisputeTriage`** — `claimId`, `modelVersion`, `inputHash`, encrypted `briefJson`, `createdAt`. Immutable. The hash proves what the model was shown, so a challenged decision can be reconstructed.

**`PlatformGoodwillPayment`** — `counselorId`, `amountCents`, `reason`, `disputeClaimId?`, `approvedByUserId`, `approvedAt`, `gatewayTransferRef?`. Platform-funded and structurally separate from escrow: paying a counselor out of another client's held money would be exactly the custody problem the design avoids.

### Claim types

| Type | Refund range | Notes |
| --- | --- | --- |
| `SCOPE_FAILURE` | 0–100% | Counselor accepted work outside what they could deliver. Full refund offers rematch to another counselor, carrying the original brief. |
| `QUALITY_SHORTFALL` | 1–70% | Delivered, but short of the agreed scope. Client states an amount and a reason. |
| `MISREPRESENTATION` | 100% | The platform garbled the client's brief to the counselor. Client refunded in full **and** the counselor receives one hour at their rate as a `PlatformGoodwillPayment`, admin-approved. |

Claims are only accepted while the escrow is `HELD` and inside the client's completion window. Once released, the payment is final on the platform — subject only to the chargeback path, which is outside platform control.

### Refund arithmetic

Proportional: platform refunds its fee share, counselor refunds theirs. On a $200 booking at 17% with a 50% upheld refund:

| | Gross | Refunded | Retained |
| --- | --- | --- | --- |
| Client | $200.00 | +$100.00 | — |
| Counselor | $166.00 | −$83.00 | $83.00 |
| Platform | $34.00 | −$17.00 | $17.00 |

All in integer minor units. `platformTakeCents = floor(net × feeBps / 10000)`; the counselor takes the remainder, so cents can neither vanish nor be invented. Refund shares are computed the same way from `refundBps`, with the client's total refund authoritative and the counselor absorbing rounding.

### Counselor standards

Dispute rate and upheld-dispute rate are computed on an admin surface from `EscrowTransaction` and `DisputeClaim`; they are not denormalised onto `Counselor` until there is enough volume for the query to hurt. Counselors past a threshold are surfaced for review, which is the mechanism behind "must maintain high standard".

## Failure modes

| Failure | Behaviour |
| --- | --- |
| Webhook delivered twice | `gatewayPaymentRef` unique; transition is a no-op if already applied |
| Webhook never arrives | Row stays `PENDING_PAYMENT`. No money moves; nothing to reconcile |
| Stripe Transfer fails on release | Status stays `HELD`, audit row records the attempt, admin alerted. Never mark released without a transfer id |
| Refund requested after release | Refused. Post-release is the chargeback path, handled by an admin |
| Counselor not onboarded to Connect | Booking blocked at checkout, before money is taken |
| Scheduler does not run | Nothing auto-releases; funds stay held. Fails safe, but silent non-release needs monitoring |
| Counselor never replies to a claim | Reply window elapses; triage proceeds without their statement, noting the absence |
| AI triage unavailable | Claim goes straight to human review with the raw materials. Triage is an aid, never a gate |
| Client files a claim at hour 71 | `DISPUTED` freezes auto-release; the window cannot overtake the claim |

## Testing

Money bugs live in arithmetic and state, both of which are pure and testable without Stripe. Stripe access sits behind a thin adapter so the state machine can be exercised without a network.

- **Fee arithmetic:** rounding remainders never lose or invent cents; zero-fee, 100%-fee and 1-cent bookings; a 100% discount (C2 forward-compat) yields a valid zero-value row.
- **Refund arithmetic:** proportional split across the full 1–70% range; the client's refund total always equals counselor giveback plus platform giveback.
- **State machine:** every legal transition permitted, every illegal one rejected — table-driven so a new status cannot be added without deciding its edges.
- **Auto-release predicate:** releases on both-complete; releases on counselor-complete past window; does **not** release on client-complete alone; does **not** release while `DISPUTED`.
- **Claim bounds:** `QUALITY_SHORTFALL` rejects 0 and anything above 7000 bps; `SCOPE_FAILURE` accepts up to 10000.
- **Triage inputs:** a named regression test asserting the triage payload contains no counseling message content, keyed off the `inputHash` builder.
- **Webhook idempotency:** the same event applied twice produces one state change and one audit row.

Live verification against Stripe test mode: a full booking, both-party completion, and a transfer landing in a test connected account.

## Migration sequence

Two migrations, matching the two implementation phases:

1. `add_escrow_core` — `platform_fee_settings`, `service_scope_agreements`, `escrow_transactions`, `escrow_audit_trail` plus its immutability trigger, `session_feedback`; `counselors` gains the Connect columns and fee override.
2. `add_dispute_resolution` — `dispute_claims`, `dispute_triage`, `platform_goodwill_payments`.

Both follow `docs/schema-changes.md`, and `npm run db:check` must pass after each.

## Phasing

**Phase 1 — escrow core.** Connect onboarding, scope agreements, checkout, webhook, state machine, fee settings, dual completion, auto-release, lane-split feedback, admin refund while `HELD`. Launchable on its own: refunds exist as an admin action.

**Phase 2 — dispute resolution.** Claims, counselor reply, AI triage, back-office console, goodwill payments, chargeback handling, rematch.

## Dependencies the implementer cannot create

- **A Stripe account with Connect enabled.** Test-mode keys suffice for verification. Without them, Phase 1 is testable only to the adapter boundary.
- **A scheduler.** `vercel.json` will carry a cron entry hitting an authenticated release route, but it only fires once deployed. Until then auto-release is triggered manually.
- **`STRIPE_CONNECT_CLIENT_ID`** and a configured Connect branding profile for hosted onboarding.

## Appendix — deferred to C2

Counselor-set pricing beyond fixed-price services, counselor-scoped discount codes, and the counselor marketing surface. `EscrowTransaction.discountCents` exists so C2 adds no column to a populated financial table. The discount rule agreed: the platform fee is charged on the discounted amount, so a counselor's discount is their own marketing spend.
