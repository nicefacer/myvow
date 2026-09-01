# Counselor Pricing Foundations & Discounts

**Date:** 2026-08-31
**Status:** Approved, ready for implementation planning
**Scope:** Subsystem C2a. Depends on C (escrow, merged). C2b — packages and retainers — is deferred.

## Problem

Counselors can list a service at one fixed price and nothing else. They cannot discount it, cannot offer a first consultation, cannot meet a family where they are financially, and cannot quote bespoke work. For a marketplace whose supply side is being recruited from ministry networks, that is the difference between a listing and a practice.

The requirement, stated directly: counselors charge what they want and how they want it, offer discounts, and generate discount codes that apply only to their own business.

## Non-goals

**Session packages and recurring retainers are C2b.** Both break the single-release assumption in C1's escrow state machine — a package releases per session drawn down, a retainer charges repeatedly — and a retainer makes MyVow a negative-option seller under FTC ROSCA, requiring pre-checkout disclosure, stored express consent, and click-to-cancel parity. That is real compliance work and gets its own spec. Nothing here touches escrow state.

**Off-platform pricing is not built.** "Charge what they want, how they want" is interpreted as full freedom over price and structure *within* the platform. Money agreed off-platform cannot be escrowed, which would remove the client protection and the entire dispute path C1 exists to provide.

Church and platform-owned discount codes are modelled but unused until D.

## Design decisions

**1. `CoachService.price` becomes `priceCents`.** The column is `Decimal(10,2)`, and C1's booking route converts it with `Math.round(Number(service.price) * 100)` — a Decimal-to-float-to-cents round trip on every booking, which is the exact hazard the integer minor-unit convention exists to prevent. Migrated through a dual-read window, the same two-phase pattern the PHI cutover used.

**2. One discount engine, owner-scoped.** A single `DiscountCode` with an `ownerType` discriminator rather than a counselor-specific table. D reuses it for courses and church codes without a second implementation, and discount logic is not something to maintain two versions of.

**3. Owner scoping is a security boundary, not a filter.** A code owned by counselor A applying to counselor B's service would let one counselor spend another's margin. Validation rejects it as `OWNER_MISMATCH`, and a named regression test covers every counselor pairing.

**4. The platform fee is charged on the discounted amount.** A counselor's discount is their own marketing spend. Confirmed during design.

**5. Quotes key on `subjectId`.** A custom quote names a price for one specific client, so it is identity-adjacent; keying on the pseudonymous token keeps it consistent with the escrow and consent ledgers.

## Architecture

```
Counselor dashboard  /coach/provider-dashboard/pricing
  ├─ services: price, pricing model, scope agreement
  ├─ intro offer toggle
  ├─ sliding-scale range
  ├─ quotes to named clients
  └─ discount codes + redemption counts
                    │
                    ▼
Client books  ──▶  validateDiscountCode()  (pure)
                    │        │
                    │        └─ REJECTED: reason surfaced to the client
                    ▼
              discountCents set on the escrow row
                    │
                    ▼
              net = gross − discount
              splitFee(net, feeBps)      ← fee on the DISCOUNTED amount
                    │
                    ▼
              existing C1 escrow flow, unchanged
```

### Pricing models

`CoachService.pricingModel`:

| Model | Fields used | Client experience |
| --- | --- | --- |
| `FIXED` | `priceCents` | Pays the listed price. |
| `SLIDING_SCALE` | `minPriceCents`, `maxPriceCents` | Chooses an amount in the range. Validated server-side — a client-supplied amount below the minimum is rejected, not clamped, so the counselor's floor is real. |
| `INTRO` | `priceCents`, may be `0` | A one-per-client first consultation. |

`INTRO` carries a per-client cap enforced against prior escrow rows, so a free consultation cannot be booked repeatedly. Copy calls it a consultation rather than treatment: a licensed clinician's advertising is regulated in several states, and "free therapy session" is a claim a board may take an interest in.

A zero-price booking already works end to end in C1: `splitFee(0, bps)` returns zeros and `releaseEscrow` skips the transfer when the payout is zero.

### `ServiceQuote`

Bespoke work for one named client. Carries its own title, description, `amountCents`, deliverables and exclusions with a content hash, an expiry, and a status of `SENT`, `ACCEPTED`, `EXPIRED` or `WITHDRAWN`. Accepting it creates an ordinary escrow booking, so quotes need no escrow changes.

Expiry is enforced at acceptance, not by a job: an expired quote simply cannot be accepted, which avoids a scheduled sweep for something that has no consequence until someone tries to pay.

### `DiscountCode`

```
id, code (unique, case-insensitive on lookup)
ownerType        COUNSELOR | CHURCH | PLATFORM
ownerCounselorId  set when ownerType = COUNSELOR
ownerChurchId     reserved for D; always null for now
discountType     PERCENTAGE | FIXED_AMOUNT
discountValue    basis points for PERCENTAGE, minor units for FIXED_AMOUNT
currency         required for FIXED_AMOUNT, ignored for PERCENTAGE
maxRedemptions, currentRedemptions
perClientLimit   default 1
validFrom, validUntil
isActive, isSingleUse
```

`DiscountRedemption` records `codeId`, `subjectId`, `escrowId`, `redeemedAt`. It enforces the per-client limit and gives counselors a record of who redeemed what.

Public promo codes carry a cap and expiry. Private codes are generated single-use, for the case a counselor wants to quietly reduce a price for one family without publishing something others could use — a common and important motion in a ministry context.

### Validation

`validateDiscountCode(code, context)` is pure: no database, no clock reads except the `now` passed in. It returns either `{ status: 'APPROVED', discountCents }` or `{ status: 'REJECTED', reason }`.

Rejection reasons, preserving the names from the originating brief and adding the two the counselor lane needs:

| Reason | Meaning |
| --- | --- |
| `COUPON_INACTIVE` | `isActive` is false |
| `COUPON_EXPIRED` | outside `validFrom`–`validUntil` |
| `MAX_REDEMPTIONS_REACHED` | `currentRedemptions >= maxRedemptions` |
| `CURRENCY_MISMATCH` | fixed-amount code against a different currency |
| `OWNER_MISMATCH` | **the security boundary** — the code's owner does not sell this service |
| `PER_CLIENT_LIMIT_REACHED` | this subject has already redeemed it the permitted number of times |

Discount arithmetic reuses C1's integer minor units. A percentage discount is `floor(gross × bps / 10000)`; a fixed-amount discount is capped at the gross, so a code larger than the price yields a free booking rather than a negative one.

### Booking integration

The booking route accepts an optional `discountCode`. On approval it sets `discountCents` on the escrow row — the column C1 reserved for exactly this — computes `net = gross − discount`, and passes `net` to `splitFee`. A `DiscountRedemption` row is written in the same transaction as the escrow row, so a redemption can never be recorded without a booking or a booking without its redemption.

`currentRedemptions` is incremented with a conditional update guarded on the cap, so two clients racing for the last redemption of a capped code cannot both succeed.

## Failure modes

| Failure | Behaviour |
| --- | --- |
| Unknown or misspelled code | Rejected with a neutral message. The response never reveals whether a code exists for a different counselor — that would leak other counselors' promotions. |
| Two clients race for the last redemption | Conditional increment guarded on the cap; the loser is rejected with `MAX_REDEMPTIONS_REACHED`. |
| Fixed-amount code exceeds the price | Discount capped at gross. Free booking, never negative. |
| Sliding-scale amount below the minimum | Rejected, not clamped. Silently raising what someone pays is worse than an error. |
| Client books a second free intro | Rejected against prior escrow rows for that service and subject. |
| Expired quote accepted | Rejected at acceptance. No scheduled sweep needed. |
| Counselor edits a service price mid-checkout | The escrow row froze its amounts at creation, so an in-flight booking is unaffected. |

## Testing

- **`OWNER_MISMATCH` regression test**, table-driven across counselor pairings: a code owned by one counselor is rejected for every other counselor's service. This is the security boundary and the test that must never be weakened.
- Every rejection reason has a direct test, including boundary cases: exactly at `maxRedemptions`, exactly at `validUntil`, exactly at `perClientLimit`.
- Discount arithmetic: a 100% code yields a valid zero-value booking; a fixed-amount code above the price caps at the price; percentage rounding never produces a negative net.
- Sliding scale: below-minimum rejected, at-minimum and at-maximum accepted, above-maximum rejected.
- Quote expiry: accepted before expiry, rejected at and after it.
- Route authorisation: a counselor cannot create, edit or delete a discount code owned by another counselor, and cannot quote on another counselor's behalf.

## Migration sequence

Two migrations:

1. `add_service_pricing` — `coach_services` gains `priceCents`, `pricingModel`, `minPriceCents`, `maxPriceCents`, `introPerClientLimit`; `price` becomes nullable for the dual-read window. Backfill script converts existing `Decimal` prices.
2. `add_discount_codes` — `discount_codes`, `discount_redemptions`, `service_quotes`.

`price` is dropped in a later migration, appended to `DROP_PLAINTEXT_PII.sql`'s successor pattern, once every reader is cut over.

`npm run db:check` must pass after each.

## Appendix — deferred to C2b

Session packages (credit drawdown with partial escrow release) and recurring monthly retainers (recurring billing plus FTC ROSCA disclosure, stored express consent, and click-to-cancel parity). Both extend the escrow state machine; neither is touched here.
