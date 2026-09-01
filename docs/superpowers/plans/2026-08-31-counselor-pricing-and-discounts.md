# Counselor Pricing & Discounts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let counselors price their work however they need — fixed, sliding scale, free consultation, bespoke quote — and run their own discounts, without any of it touching escrow state.

**Architecture:** Discount validation and pricing arithmetic are pure, database-free modules Jest exercises directly, including the owner-scoping security boundary. The booking route gains one optional field; everything downstream is C1's existing escrow flow with a smaller `net`.

**Tech Stack:** Next.js 15 (App Router), Prisma 5 + PostgreSQL, TypeScript 5, Jest 29, Zod 3.

**Spec:** `docs/superpowers/specs/2026-08-31-counselor-pricing-and-discounts-design.md`

## Global Constraints

- **Money is integer minor units.** Reuse `splitFee`/`splitRefund` from `@/lib/escrow/money`. Never `Decimal`, never floats.
- **`OWNER_MISMATCH` is a security boundary.** A code owned by one counselor must be structurally unable to discount another's service.
- **Never reveal whether a code exists for a different counselor.** That leaks other counselors' promotions. Unknown and owner-mismatched codes get the same neutral client-facing message.
- **The platform fee is charged on the discounted amount.** `net = gross − discount`, then `splitFee(net, feeBps)`.
- **Discounts never go negative.** A fixed-amount code above the price caps at the price, yielding a free booking.
- **Sliding-scale amounts below the minimum are rejected, not clamped.** Silently raising what someone pays is worse than an error.
- **Quotes key on `subjectId`, never `userId`.**
- **Nothing in this plan changes `EscrowStatus` or the escrow state machine.** If a task seems to need that, stop — it belongs in C2b.
- **Rejection reason names are fixed:** `COUPON_INACTIVE`, `COUPON_EXPIRED`, `MAX_REDEMPTIONS_REACHED`, `CURRENCY_MISMATCH`, `OWNER_MISMATCH`, `PER_CLIENT_LIMIT_REACHED`.
- **Intro offers are described as a "consultation", never "therapy" or "treatment".** A licensed clinician's advertising is regulated in several states.
- Follow existing conventions: `@/` alias, `@@map()` snake_case, `@db.Timestamptz(6)`, `@db.Uuid` for new keys, `///` comments explaining *why*.
- Schema changes follow `docs/schema-changes.md`. `npm run db:check` after every migration.
- Commit after every task. `npm test` before each commit.

---

### Task 1: Discount validation engine

The pure core, including the security boundary.

**Files:**
- Create: `src/lib/pricing/discounts.ts`
- Test: `__tests__/pricing-discounts.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `type DiscountRejectionReason = 'COUPON_INACTIVE' | 'COUPON_EXPIRED' | 'MAX_REDEMPTIONS_REACHED' | 'CURRENCY_MISMATCH' | 'OWNER_MISMATCH' | 'PER_CLIENT_LIMIT_REACHED'`
  - `interface DiscountCandidate { ownerType: 'COUNSELOR' | 'CHURCH' | 'PLATFORM'; ownerCounselorId: string | null; discountType: 'PERCENTAGE' | 'FIXED_AMOUNT'; discountValue: number; currency: string | null; maxRedemptions: number; currentRedemptions: number; perClientLimit: number; validFrom: Date; validUntil: Date; isActive: boolean }`
  - `interface DiscountContext { counselorId: string; currency: string; grossCents: number; subjectRedemptions: number; now: Date }`
  - `type DiscountVerdict = { status: 'APPROVED'; discountCents: number } | { status: 'REJECTED'; reason: DiscountRejectionReason }`
  - `validateDiscountCode(candidate: DiscountCandidate, context: DiscountContext): DiscountVerdict`

- [ ] **Step 1: Write the failing test**

Create `__tests__/pricing-discounts.test.ts`:

```ts
import {
  validateDiscountCode,
  type DiscountCandidate,
  type DiscountContext,
} from '@/lib/pricing/discounts'

const NOW = new Date('2026-09-01T12:00:00Z')

function candidate(over: Partial<DiscountCandidate> = {}): DiscountCandidate {
  return {
    ownerType: 'COUNSELOR',
    ownerCounselorId: 'counselor-a',
    discountType: 'PERCENTAGE',
    discountValue: 2500,
    currency: null,
    maxRedemptions: 100,
    currentRedemptions: 0,
    perClientLimit: 1,
    validFrom: new Date('2026-08-01T00:00:00Z'),
    validUntil: new Date('2026-10-01T00:00:00Z'),
    isActive: true,
    ...over,
  }
}

function context(over: Partial<DiscountContext> = {}): DiscountContext {
  return {
    counselorId: 'counselor-a',
    currency: 'USD',
    grossCents: 20000,
    subjectRedemptions: 0,
    now: NOW,
    ...over,
  }
}

describe('validateDiscountCode — approval', () => {
  it('applies a percentage discount', () => {
    expect(validateDiscountCode(candidate(), context())).toEqual({
      status: 'APPROVED',
      discountCents: 5000,
    })
  })

  it('applies a fixed-amount discount', () => {
    const c = candidate({ discountType: 'FIXED_AMOUNT', discountValue: 2500, currency: 'USD' })
    expect(validateDiscountCode(c, context())).toEqual({ status: 'APPROVED', discountCents: 2500 })
  })

  it('a 100% code yields a free booking, not a negative one', () => {
    const c = candidate({ discountValue: 10000 })
    expect(validateDiscountCode(c, context())).toEqual({
      status: 'APPROVED',
      discountCents: 20000,
    })
  })

  it('caps a fixed-amount code larger than the price at the price', () => {
    const c = candidate({ discountType: 'FIXED_AMOUNT', discountValue: 999999, currency: 'USD' })
    expect(validateDiscountCode(c, context())).toEqual({
      status: 'APPROVED',
      discountCents: 20000,
    })
  })

  it('never produces a discount above the gross, at any percentage', () => {
    for (let bps = 0; bps <= 10000; bps += 13) {
      const verdict = validateDiscountCode(candidate({ discountValue: bps }), context())
      if (verdict.status !== 'APPROVED') throw new Error('expected approval')
      expect(verdict.discountCents).toBeGreaterThanOrEqual(0)
      expect(verdict.discountCents).toBeLessThanOrEqual(20000)
    }
  })
})

// The security boundary. A code owned by one counselor applying to another's
// service would let one counselor spend another's margin.
describe('validateDiscountCode — OWNER_MISMATCH is a security boundary', () => {
  it('REGRESSION: a counselor code is rejected for every other counselor', () => {
    for (const owner of ['counselor-a', 'counselor-b', 'counselor-c']) {
      for (const booking of ['counselor-a', 'counselor-b', 'counselor-c']) {
        const verdict = validateDiscountCode(
          candidate({ ownerCounselorId: owner }),
          context({ counselorId: booking })
        )
        if (owner === booking) {
          expect(verdict.status).toBe('APPROVED')
        } else {
          expect(verdict).toEqual({ status: 'REJECTED', reason: 'OWNER_MISMATCH' })
        }
      }
    }
  })

  it('rejects a counselor-owned code with no owner set', () => {
    expect(validateDiscountCode(candidate({ ownerCounselorId: null }), context())).toEqual({
      status: 'REJECTED',
      reason: 'OWNER_MISMATCH',
    })
  })

  it('a PLATFORM code applies to any counselor', () => {
    const c = candidate({ ownerType: 'PLATFORM', ownerCounselorId: null })
    expect(validateDiscountCode(c, context({ counselorId: 'anyone' })).status).toBe('APPROVED')
  })

  // Church codes are modelled but unusable until D wires church membership.
  it('a CHURCH code is rejected in the counselor lane for now', () => {
    const c = candidate({ ownerType: 'CHURCH', ownerCounselorId: null })
    expect(validateDiscountCode(c, context())).toEqual({
      status: 'REJECTED',
      reason: 'OWNER_MISMATCH',
    })
  })
})

describe('validateDiscountCode — rejections', () => {
  it('rejects an inactive code', () => {
    expect(validateDiscountCode(candidate({ isActive: false }), context())).toEqual({
      status: 'REJECTED',
      reason: 'COUPON_INACTIVE',
    })
  })

  it('rejects a code before it starts', () => {
    const c = candidate({ validFrom: new Date('2026-09-02T00:00:00Z') })
    expect(validateDiscountCode(c, context()).status).toBe('REJECTED')
    expect(validateDiscountCode(c, context())).toEqual({
      status: 'REJECTED',
      reason: 'COUPON_EXPIRED',
    })
  })

  it('rejects a code after it ends', () => {
    const c = candidate({ validUntil: new Date('2026-08-31T00:00:00Z') })
    expect(validateDiscountCode(c, context())).toEqual({
      status: 'REJECTED',
      reason: 'COUPON_EXPIRED',
    })
  })

  it('accepts a code exactly at its final instant', () => {
    const c = candidate({ validUntil: NOW })
    expect(validateDiscountCode(c, context()).status).toBe('APPROVED')
  })

  it('rejects a code at its redemption cap', () => {
    const c = candidate({ maxRedemptions: 500, currentRedemptions: 500 })
    expect(validateDiscountCode(c, context())).toEqual({
      status: 'REJECTED',
      reason: 'MAX_REDEMPTIONS_REACHED',
    })
  })

  it('accepts a code one below its cap', () => {
    const c = candidate({ maxRedemptions: 500, currentRedemptions: 499 })
    expect(validateDiscountCode(c, context()).status).toBe('APPROVED')
  })

  it('rejects a fixed-amount code in another currency', () => {
    const c = candidate({ discountType: 'FIXED_AMOUNT', discountValue: 2500, currency: 'USD' })
    expect(validateDiscountCode(c, context({ currency: 'NGN' }))).toEqual({
      status: 'REJECTED',
      reason: 'CURRENCY_MISMATCH',
    })
  })

  it('a percentage code is currency-agnostic', () => {
    expect(validateDiscountCode(candidate(), context({ currency: 'NGN' })).status).toBe('APPROVED')
  })

  it('rejects a subject who has hit the per-client limit', () => {
    expect(validateDiscountCode(candidate(), context({ subjectRedemptions: 1 }))).toEqual({
      status: 'REJECTED',
      reason: 'PER_CLIENT_LIMIT_REACHED',
    })
  })

  it('allows a second redemption when the limit permits it', () => {
    const c = candidate({ perClientLimit: 2 })
    expect(validateDiscountCode(c, context({ subjectRedemptions: 1 })).status).toBe('APPROVED')
  })
})
```

- [ ] **Step 2: Run the test and verify it fails**

Run: `npx jest __tests__/pricing-discounts.test.ts`
Expected: FAIL — `Cannot find module '@/lib/pricing/discounts'`

- [ ] **Step 3: Write the implementation**

Create `src/lib/pricing/discounts.ts`:

```ts
/**
 * Discount code validation.
 *
 * Pure: no database, no environment, no clock reads except the `now` passed
 * in. That makes the security boundary below directly testable, which matters
 * more here than anywhere else in this subsystem.
 *
 * One engine for every owner. Subsystem D reuses it for course and church
 * codes rather than growing a second implementation -- discount logic is not
 * something to maintain two versions of.
 */

export type DiscountRejectionReason =
  | 'COUPON_INACTIVE'
  | 'COUPON_EXPIRED'
  | 'MAX_REDEMPTIONS_REACHED'
  | 'CURRENCY_MISMATCH'
  | 'OWNER_MISMATCH'
  | 'PER_CLIENT_LIMIT_REACHED'

export interface DiscountCandidate {
  ownerType: 'COUNSELOR' | 'CHURCH' | 'PLATFORM'
  ownerCounselorId: string | null
  discountType: 'PERCENTAGE' | 'FIXED_AMOUNT'
  /** Basis points for PERCENTAGE, minor units for FIXED_AMOUNT. */
  discountValue: number
  /** Required for FIXED_AMOUNT; ignored for PERCENTAGE. */
  currency: string | null
  maxRedemptions: number
  currentRedemptions: number
  perClientLimit: number
  validFrom: Date
  validUntil: Date
  isActive: boolean
}

export interface DiscountContext {
  counselorId: string
  currency: string
  grossCents: number
  /** How many times this subject has already redeemed this code. */
  subjectRedemptions: number
  now: Date
}

export type DiscountVerdict =
  | { status: 'APPROVED'; discountCents: number }
  | { status: 'REJECTED'; reason: DiscountRejectionReason }

const BPS_DENOMINATOR = 10_000

function reject(reason: DiscountRejectionReason): DiscountVerdict {
  return { status: 'REJECTED', reason }
}

/**
 * Whether this code's owner sells the thing being bought.
 *
 * THIS IS A SECURITY BOUNDARY, not a filter. A code owned by counselor A
 * applying to counselor B's service would let one counselor spend another's
 * margin. A named regression test covers every counselor pairing.
 *
 * CHURCH codes are modelled for subsystem D and are rejected here: there is no
 * church membership to check against yet, and defaulting to "allow" on an
 * unimplemented branch is how scoping bugs happen.
 */
function ownsThisSale(candidate: DiscountCandidate, context: DiscountContext): boolean {
  if (candidate.ownerType === 'PLATFORM') return true
  if (candidate.ownerType === 'COUNSELOR') {
    return (
      candidate.ownerCounselorId !== null && candidate.ownerCounselorId === context.counselorId
    )
  }
  return false
}

export function validateDiscountCode(
  candidate: DiscountCandidate,
  context: DiscountContext
): DiscountVerdict {
  // Ownership first: a caller must not be able to learn anything about a code
  // that is not theirs by observing which other rejection it produces.
  if (!ownsThisSale(candidate, context)) return reject('OWNER_MISMATCH')

  if (!candidate.isActive) return reject('COUPON_INACTIVE')

  if (context.now < candidate.validFrom || context.now > candidate.validUntil) {
    return reject('COUPON_EXPIRED')
  }

  if (candidate.currentRedemptions >= candidate.maxRedemptions) {
    return reject('MAX_REDEMPTIONS_REACHED')
  }

  if (context.subjectRedemptions >= candidate.perClientLimit) {
    return reject('PER_CLIENT_LIMIT_REACHED')
  }

  if (
    candidate.discountType === 'FIXED_AMOUNT' &&
    candidate.currency !== null &&
    candidate.currency !== context.currency
  ) {
    return reject('CURRENCY_MISMATCH')
  }

  const raw =
    candidate.discountType === 'PERCENTAGE'
      ? Math.floor((context.grossCents * candidate.discountValue) / BPS_DENOMINATOR)
      : candidate.discountValue

  // Capped at the gross so a generous code produces a free booking rather than
  // a negative one, and floored at zero so a nonsense value cannot add money.
  const discountCents = Math.max(0, Math.min(raw, context.grossCents))

  return { status: 'APPROVED', discountCents }
}
```

- [ ] **Step 4: Run the test and verify it passes**

Run: `npx jest __tests__/pricing-discounts.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/pricing/discounts.ts __tests__/pricing-discounts.test.ts
git commit -m "Add the owner-scoped discount validation engine"
```

---

### Task 2: Pricing model rules

**Files:**
- Create: `src/lib/pricing/models.ts`
- Test: `__tests__/pricing-models.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `type PricingModelName = 'FIXED' | 'SLIDING_SCALE' | 'INTRO'`
  - `type PriceRejectionReason = 'BELOW_MINIMUM' | 'ABOVE_MAXIMUM' | 'AMOUNT_NOT_ALLOWED' | 'RANGE_INVALID'`
  - `type PriceVerdict = { status: 'OK'; grossCents: number } | { status: 'REJECTED'; reason: PriceRejectionReason }`
  - `resolveBookingPrice(service: PricedService, chosenCents: number | null): PriceVerdict`
  - `interface PricedService { pricingModel: PricingModelName; priceCents: number; minPriceCents: number | null; maxPriceCents: number | null }`

- [ ] **Step 1: Write the failing test**

Create `__tests__/pricing-models.test.ts`:

```ts
import { resolveBookingPrice, type PricedService } from '@/lib/pricing/models'

const fixed: PricedService = {
  pricingModel: 'FIXED',
  priceCents: 20000,
  minPriceCents: null,
  maxPriceCents: null,
}

const sliding: PricedService = {
  pricingModel: 'SLIDING_SCALE',
  priceCents: 15000,
  minPriceCents: 8000,
  maxPriceCents: 25000,
}

const intro: PricedService = {
  pricingModel: 'INTRO',
  priceCents: 0,
  minPriceCents: null,
  maxPriceCents: null,
}

describe('FIXED', () => {
  it('uses the listed price and ignores a chosen amount', () => {
    expect(resolveBookingPrice(fixed, null)).toEqual({ status: 'OK', grossCents: 20000 })
    expect(resolveBookingPrice(fixed, 100)).toEqual({ status: 'OK', grossCents: 20000 })
  })
})

describe('SLIDING_SCALE', () => {
  it('accepts an amount inside the range', () => {
    expect(resolveBookingPrice(sliding, 12000)).toEqual({ status: 'OK', grossCents: 12000 })
  })

  it('accepts exactly the minimum and exactly the maximum', () => {
    expect(resolveBookingPrice(sliding, 8000)).toEqual({ status: 'OK', grossCents: 8000 })
    expect(resolveBookingPrice(sliding, 25000)).toEqual({ status: 'OK', grossCents: 25000 })
  })

  // Rejected, never clamped. Silently raising what somebody pays is worse
  // than an error, especially for a client choosing what they can afford.
  it('REJECTS below the minimum rather than clamping', () => {
    expect(resolveBookingPrice(sliding, 7999)).toEqual({
      status: 'REJECTED',
      reason: 'BELOW_MINIMUM',
    })
  })

  it('rejects above the maximum', () => {
    expect(resolveBookingPrice(sliding, 25001)).toEqual({
      status: 'REJECTED',
      reason: 'ABOVE_MAXIMUM',
    })
  })

  it('requires the client to choose', () => {
    expect(resolveBookingPrice(sliding, null)).toEqual({
      status: 'REJECTED',
      reason: 'AMOUNT_NOT_ALLOWED',
    })
  })

  it('rejects a non-integer or negative amount', () => {
    expect(resolveBookingPrice(sliding, 12000.5).status).toBe('REJECTED')
    expect(resolveBookingPrice(sliding, -1).status).toBe('REJECTED')
  })

  it('rejects a service whose range is back to front', () => {
    const broken: PricedService = { ...sliding, minPriceCents: 25000, maxPriceCents: 8000 }
    expect(resolveBookingPrice(broken, 12000)).toEqual({
      status: 'REJECTED',
      reason: 'RANGE_INVALID',
    })
  })

  it('rejects a sliding-scale service with no range set', () => {
    const broken: PricedService = { ...sliding, minPriceCents: null, maxPriceCents: null }
    expect(resolveBookingPrice(broken, 12000)).toEqual({
      status: 'REJECTED',
      reason: 'RANGE_INVALID',
    })
  })
})

describe('INTRO', () => {
  it('is free when priced at zero', () => {
    expect(resolveBookingPrice(intro, null)).toEqual({ status: 'OK', grossCents: 0 })
  })

  it('can be a reduced rather than free rate', () => {
    expect(resolveBookingPrice({ ...intro, priceCents: 2500 }, null)).toEqual({
      status: 'OK',
      grossCents: 2500,
    })
  })

  it('ignores a chosen amount', () => {
    expect(resolveBookingPrice(intro, 9999)).toEqual({ status: 'OK', grossCents: 0 })
  })
})
```

- [ ] **Step 2: Run the test and verify it fails**

Run: `npx jest __tests__/pricing-models.test.ts`
Expected: FAIL — `Cannot find module '@/lib/pricing/models'`

- [ ] **Step 3: Write the implementation**

Create `src/lib/pricing/models.ts`:

```ts
/**
 * Resolves what a booking actually costs, given the service's pricing model
 * and whatever the client chose.
 *
 * Pure, and deliberately strict: a client-supplied amount is validated rather
 * than trusted, because it arrives from the browser and decides what gets
 * charged.
 */

export type PricingModelName = 'FIXED' | 'SLIDING_SCALE' | 'INTRO'

export type PriceRejectionReason =
  | 'BELOW_MINIMUM'
  | 'ABOVE_MAXIMUM'
  | 'AMOUNT_NOT_ALLOWED'
  | 'RANGE_INVALID'

export interface PricedService {
  pricingModel: PricingModelName
  priceCents: number
  minPriceCents: number | null
  maxPriceCents: number | null
}

export type PriceVerdict =
  | { status: 'OK'; grossCents: number }
  | { status: 'REJECTED'; reason: PriceRejectionReason }

export function resolveBookingPrice(
  service: PricedService,
  chosenCents: number | null
): PriceVerdict {
  if (service.pricingModel === 'FIXED' || service.pricingModel === 'INTRO') {
    // A chosen amount is ignored rather than rejected: the client UI does not
    // offer one for these models, so its presence is noise, not an attack.
    return { status: 'OK', grossCents: service.priceCents }
  }

  const { minPriceCents, maxPriceCents } = service
  if (
    minPriceCents === null ||
    maxPriceCents === null ||
    minPriceCents > maxPriceCents ||
    minPriceCents < 0
  ) {
    // A misconfigured range must not silently fall back to the list price --
    // that would charge someone an amount nobody agreed on.
    return { status: 'REJECTED', reason: 'RANGE_INVALID' }
  }

  if (chosenCents === null || !Number.isInteger(chosenCents) || chosenCents < 0) {
    return { status: 'REJECTED', reason: 'AMOUNT_NOT_ALLOWED' }
  }

  if (chosenCents < minPriceCents) return { status: 'REJECTED', reason: 'BELOW_MINIMUM' }
  if (chosenCents > maxPriceCents) return { status: 'REJECTED', reason: 'ABOVE_MAXIMUM' }

  return { status: 'OK', grossCents: chosenCents }
}
```

- [ ] **Step 4: Run the test and verify it passes**

Run: `npx jest __tests__/pricing-models.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/pricing/models.ts __tests__/pricing-models.test.ts
git commit -m "Add pricing model resolution"
```

---

### Task 3: Schema, migrations and the price backfill

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/20260903000000_add_service_pricing/migration.sql`
- Create: `prisma/migrations/20260903010000_add_discount_codes/migration.sql`
- Create: `scripts/backfill-service-prices.ts`
- Modify: `package.json`

**Interfaces:**
- Consumes: existing `CoachService`, `Counselor`, `EscrowTransaction`.
- Produces: enums `PricingModel`, `DiscountOwnerType`, `DiscountType`, `QuoteStatus`; models `DiscountCode`, `DiscountRedemption`, `ServiceQuote`; new `CoachService` columns.

- [ ] **Step 1: Extend `CoachService`**

In `prisma/schema.prisma`, inside `model CoachService`, replace the price block:

```prisma
  price           Decimal @db.Decimal(10, 2)
  currency        String  @default("USD")
```

with:

```prisma
  /// Plaintext decimal price, retained only for the dual-read window.
  /// @deprecated read priceCents instead. C1's booking route was converting
  /// this with Number(price) * 100 on every booking -- a decimal-to-float-to-
  /// cents round trip, which is exactly the hazard integer minor units avoid.
  price    Decimal? @db.Decimal(10, 2)
  /// Integer minor units, matching Counselor.hourlyRateCents.
  priceCents Int    @default(0)
  currency   String @default("USD")

  pricingModel PricingModel @default(FIXED)
  /// Sliding scale bounds. Both required when pricingModel is SLIDING_SCALE.
  minPriceCents Int?
  maxPriceCents Int?
  /// How many times one client may book an INTRO service. Stops a free
  /// consultation being taken repeatedly.
  introPerClientLimit Int @default(1)
```

- [ ] **Step 2: Add the new models**

Append to `prisma/schema.prisma`:

```prisma
enum PricingModel {
  FIXED
  SLIDING_SCALE
  INTRO
}

enum DiscountOwnerType {
  COUNSELOR
  CHURCH
  PLATFORM
}

enum DiscountType {
  PERCENTAGE
  FIXED_AMOUNT
}

enum QuoteStatus {
  SENT
  ACCEPTED
  EXPIRED
  WITHDRAWN
}

/// A discount code, scoped to whoever owns it.
///
/// One engine for every owner: subsystem D reuses this for course and church
/// codes rather than growing a second implementation. The owner scoping is a
/// security boundary -- a code owned by one counselor applying to another's
/// service would let one counselor spend another's margin.
model DiscountCode {
  id   String @id @default(uuid()) @db.Uuid
  /// Stored uppercase; lookups uppercase the input.
  code String @unique @db.VarChar(40)

  ownerType        DiscountOwnerType
  ownerCounselorId String?           @db.Uuid
  ownerCounselor   Counselor?        @relation(fields: [ownerCounselorId], references: [id], onDelete: Cascade)
  /// Reserved for subsystem D. Always null until church tenancy exists.
  ownerChurchId    String?           @db.Uuid

  discountType DiscountType
  /// Basis points for PERCENTAGE, minor units for FIXED_AMOUNT.
  discountValue Int
  /// Required for FIXED_AMOUNT; null for PERCENTAGE, which is
  /// currency-agnostic.
  currency      String? @db.VarChar(3)

  maxRedemptions     Int @default(1000)
  currentRedemptions Int @default(0)
  /// How many times one client may use it. 1 by default.
  perClientLimit     Int @default(1)

  validFrom  DateTime @db.Timestamptz(6)
  validUntil DateTime @db.Timestamptz(6)

  isActive    Boolean @default(true)
  /// Private codes handed to one client, rather than published promotions.
  isSingleUse Boolean @default(false)

  /// Counselor-facing label, never shown to clients.
  note String? @db.VarChar(200)

  redemptions DiscountRedemption[]

  createdAt DateTime @default(now()) @db.Timestamptz(6)
  updatedAt DateTime @updatedAt @db.Timestamptz(6)

  @@index([ownerCounselorId, isActive])
  @@index([isActive, validUntil])
  @@map("discount_codes")
}

/// One use of a code. Enforces the per-client limit and gives counselors a
/// record of who redeemed what.
model DiscountRedemption {
  id     String       @id @default(uuid()) @db.Uuid
  codeId String       @db.Uuid
  code   DiscountCode @relation(fields: [codeId], references: [id], onDelete: Cascade)

  /// Pseudonymous proxy token, matching User.subjectId. No FK, by design.
  subjectId String @db.Uuid
  escrowId  String @unique @db.Uuid

  discountCents Int

  redeemedAt DateTime @default(now()) @db.Timestamptz(6)

  @@index([codeId, subjectId])
  @@map("discount_redemptions")
}

/// A bespoke price quoted to one named client.
///
/// Keyed on subjectId rather than userId, like the escrow and consent ledgers:
/// a quote names a price for a specific person, so it is identity-adjacent.
model ServiceQuote {
  id String @id @default(uuid()) @db.Uuid

  counselorId String    @db.Uuid
  counselor   Counselor @relation(fields: [counselorId], references: [id], onDelete: Cascade)

  /// Pseudonymous proxy token. No FK, by design.
  subjectId String @db.Uuid

  title       String  @db.VarChar(150)
  description String?

  amountCents Int
  currency    String @db.VarChar(3)

  includedDeliverables String
  exclusions           String
  /// Same construction as ServiceScopeAgreement.contentHash.
  contentHash          String @db.VarChar(64)

  expiresAt DateTime    @db.Timestamptz(6)
  status    QuoteStatus @default(SENT)

  acceptedEscrowId String? @db.Uuid

  createdAt DateTime @default(now()) @db.Timestamptz(6)
  updatedAt DateTime @updatedAt @db.Timestamptz(6)

  @@index([subjectId, status])
  @@index([counselorId, status])
  @@map("service_quotes")
}
```

In `model Counselor`, add to the relation block:

```prisma
  discountCodes DiscountCode[]
  quotes        ServiceQuote[]
```

- [ ] **Step 3: Generate both migrations**

Follow `docs/schema-changes.md`. Create the shadow database, then generate the combined diff and split it into two directories: everything touching `coach_services` into `20260903000000_add_service_pricing/migration.sql`, and the three new tables into `20260903010000_add_discount_codes/migration.sql`.

Prepend to the first:

```sql
-- coach_services.price becomes priceCents.
--
-- C1's booking route was converting the decimal with Number(price) * 100 on
-- every booking -- a decimal-to-float-to-cents round trip, which is the exact
-- hazard the integer minor-unit convention exists to prevent. Two-phase, like
-- the PHI cutover: the column is added, backfilled by
-- scripts/backfill-service-prices.ts, and `price` is dropped once every reader
-- is cut over.
```

Prepend to the second:

```sql
-- Discount codes, redemptions and bespoke quotes.
--
-- One discount engine for every owner type, so subsystem D reuses it for
-- course and church codes. Owner scoping is enforced in
-- src/lib/pricing/discounts.ts and is a security boundary: a code owned by one
-- counselor must not be able to discount another counselor's service.
```

Apply:

```bash
npx prisma migrate deploy
npx prisma generate
npm run db:check
```

Expected: both apply, no drift.

- [ ] **Step 4: Write the backfill**

Create `scripts/backfill-service-prices.ts`:

```ts
/**
 * Converts coach_services.price (Decimal) into priceCents (Int).
 *
 * Idempotent: rows already carrying a non-zero priceCents are skipped, so
 * re-running after an interruption costs nothing. Dry-run by default.
 *
 *   npm run prices:backfill              # report only
 *   npm run prices:backfill -- --commit  # write
 */
import './load-env'
import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()
const COMMIT = process.argv.includes('--commit')

async function main() {
  console.log(COMMIT ? 'Backfilling service prices (COMMIT)' : 'Dry run — no writes')

  const rows = await prisma.coachService.findMany({
    where: { priceCents: 0, price: { not: null } },
    select: { id: true, title: true, price: true },
  })

  let converted = 0
  for (const row of rows) {
    if (row.price === null) continue
    // Decimal.toFixed(2) then strip the point: avoids the float round trip
    // this migration exists to remove.
    const cents = Number(row.price.toFixed(2).replace('.', ''))
    if (!Number.isInteger(cents) || cents < 0) {
      console.error(`  skipping ${row.id} (${row.title}): cannot convert ${row.price}`)
      continue
    }
    console.log(`  ${row.title}: ${row.price} -> ${cents}c`)
    if (COMMIT) {
      await prisma.coachService.update({ where: { id: row.id }, data: { priceCents: cents } })
    }
    converted++
  }

  console.log(`converted: ${converted} of ${rows.length}`)
  if (!COMMIT) console.log('Re-run with --commit to write.')
}

main()
  .catch((err) => {
    console.error(err)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
```

Add to `package.json` scripts:

```json
    "prices:backfill": "npx ts-node --project scripts/tsconfig.json scripts/backfill-service-prices.ts",
```

- [ ] **Step 5: Run the backfill and verify**

```bash
npm run prices:backfill
npm run prices:backfill -- --commit
npm run prices:backfill
```

Expected: dry run lists conversions, commit writes them, the third run reports `converted: 0` — proving idempotence.

- [ ] **Step 6: Commit**

```bash
git add prisma/schema.prisma prisma/migrations scripts/backfill-service-prices.ts package.json
git commit -m "Add pricing and discount schema, convert prices to minor units"
```

---

### Task 4: Wire discounts and pricing models into booking

**Files:**
- Create: `src/lib/pricing/redeem.ts`
- Modify: `src/app/api/counseling/booking/route.ts`
- Modify: `src/lib/escrow/ledger.ts`

**Interfaces:**
- Consumes: `validateDiscountCode` from `@/lib/pricing/discounts`; `resolveBookingPrice` from `@/lib/pricing/models`; `createBooking` from `@/lib/escrow/ledger`.
- Produces: `resolveDiscount(input): Promise<{ discountCents: number; codeId: string | null; error: string | null }>` from `redeem.ts`; `createBooking` gains `grossCents`, `discountCents` and `discountCodeId` parameters.

- [ ] **Step 1: Write the redemption resolver**

Create `src/lib/pricing/redeem.ts`:

```ts
import { PrismaClient } from '@prisma/client'
import { validateDiscountCode } from '@/lib/pricing/discounts'

const prisma = new PrismaClient()

/**
 * Looks a code up and validates it against this sale.
 *
 * The client-facing error is deliberately identical for an unknown code and
 * one belonging to a different counselor. Distinguishing them would let anyone
 * probe for other counselors' live promotions.
 */
export async function resolveDiscount(input: {
  code: string | null
  counselorId: string
  currency: string
  grossCents: number
  subjectId: string
}): Promise<{ discountCents: number; codeId: string | null; error: string | null }> {
  if (!input.code) return { discountCents: 0, codeId: null, error: null }

  const record = await prisma.discountCode.findUnique({
    where: { code: input.code.trim().toUpperCase() },
  })
  if (!record) {
    return { discountCents: 0, codeId: null, error: 'That code is not valid for this booking.' }
  }

  const subjectRedemptions = await prisma.discountRedemption.count({
    where: { codeId: record.id, subjectId: input.subjectId },
  })

  const verdict = validateDiscountCode(
    {
      ownerType: record.ownerType,
      ownerCounselorId: record.ownerCounselorId,
      discountType: record.discountType,
      discountValue: record.discountValue,
      currency: record.currency,
      maxRedemptions: record.maxRedemptions,
      currentRedemptions: record.currentRedemptions,
      perClientLimit: record.perClientLimit,
      validFrom: record.validFrom,
      validUntil: record.validUntil,
      isActive: record.isActive,
    },
    {
      counselorId: input.counselorId,
      currency: input.currency,
      grossCents: input.grossCents,
      subjectRedemptions,
      now: new Date(),
    }
  )

  if (verdict.status === 'REJECTED') {
    // OWNER_MISMATCH is reported as "not valid for this booking", the same as
    // an unknown code, so nothing leaks about other counselors' promotions.
    const message =
      verdict.reason === 'COUPON_EXPIRED'
        ? 'That code has expired.'
        : verdict.reason === 'MAX_REDEMPTIONS_REACHED'
          ? 'That code has been fully redeemed.'
          : verdict.reason === 'PER_CLIENT_LIMIT_REACHED'
            ? 'You have already used that code.'
            : 'That code is not valid for this booking.'
    return { discountCents: 0, codeId: null, error: message }
  }

  return { discountCents: verdict.discountCents, codeId: record.id, error: null }
}
```

- [ ] **Step 2: Extend `createBooking`**

In `src/lib/escrow/ledger.ts`, change the `createBooking` signature and body. Replace:

```ts
  amountCents: number
```

in the input type with:

```ts
  /** Price before any discount. */
  grossCents: number
  discountCents: number
  discountCodeId: string | null
```

Then inside the function, replace:

```ts
  const feeBps = await activePlatformFeeBps(input.counselorId)
  const { platformTakeCents, counselorPayoutCents } = splitFee(input.amountCents, feeBps)
  const scope = await activeScopeFor(input.serviceId)
```

with:

```ts
  const feeBps = await activePlatformFeeBps(input.counselorId)
  // The platform fee is charged on the DISCOUNTED amount: a counselor's
  // discount is their own marketing spend, not a cost shared with the
  // platform.
  const netCents = Math.max(0, input.grossCents - input.discountCents)
  const { platformTakeCents, counselorPayoutCents } = splitFee(netCents, feeBps)
  const scope = await activeScopeFor(input.serviceId)
```

Replace the four amount fields in the `create` call:

```ts
      grossAmountSourceCents: input.amountCents,
      grossAmountTargetCents: input.amountCents,
```

with:

```ts
      grossAmountSourceCents: netCents,
      grossAmountTargetCents: netCents,
      discountCents: input.discountCents,
```

and the checkout call's `amountCents: input.amountCents` with `amountCents: netCents`.

Finally, write the redemption in the same transaction as the escrow row, so a redemption without a booking is not expressible. Replace the `prisma.escrowTransaction.create({...})` call with:

```ts
  const escrow = await prisma.$transaction(async (tx) => {
    const created = await tx.escrowTransaction.create({
      data: {
        subjectId: input.subjectId,
        counselorId: input.counselorId,
        serviceId: input.serviceId,
        scopeAgreementId: scope?.id ?? null,
        scopeContentHash: scope?.contentHash ?? null,
        sourceCurrency: input.currency,
        targetCurrency: input.currency,
        grossAmountSourceCents: netCents,
        grossAmountTargetCents: netCents,
        discountCents: input.discountCents,
        platformFeeBps: feeBps,
        platformTakeCents,
        counselorPayoutCents,
        gatewayPaymentRef: `pending_${crypto.randomUUID()}`,
      },
      select: { id: true },
    })

    if (input.discountCodeId) {
      // Conditional increment guarded on the cap, so two clients racing for
      // the last redemption of a capped code cannot both succeed.
      const claimed = await tx.discountCode.updateMany({
        where: { id: input.discountCodeId, currentRedemptions: { lt: tx.discountCode.fields.maxRedemptions } },
        data: { currentRedemptions: { increment: 1 } },
      })
      if (claimed.count === 0) throw new Error('That code has been fully redeemed.')

      await tx.discountRedemption.create({
        data: {
          codeId: input.discountCodeId,
          subjectId: input.subjectId,
          escrowId: created.id,
          discountCents: input.discountCents,
        },
      })
    }

    return created
  })
```

**Note on the guard:** `tx.discountCode.fields` is Prisma 5's field-reference syntax, comparing one column against another. If the installed client does not expose it, use a raw conditional update instead — the important property either way is that the cap check and the increment happen in one statement, so two clients racing for the last redemption cannot both win:

```ts
      const claimed: number = await tx.$executeRaw`
        UPDATE discount_codes
        SET "currentRedemptions" = "currentRedemptions" + 1
        WHERE id = ${input.discountCodeId}::uuid
          AND "currentRedemptions" < "maxRedemptions"`
      if (claimed === 0) throw new Error('That code has been fully redeemed.')
```

- [ ] **Step 3: Update the booking route**

In `src/app/api/counseling/booking/route.ts`, extend the schema:

```ts
const bodySchema = z.object({
  counselorId: z.string().uuid(),
  serviceId: z.string(),
  /** Required for SLIDING_SCALE services, ignored otherwise. */
  chosenAmountCents: z.number().int().min(0).optional(),
  discountCode: z.string().max(40).optional(),
})
```

Add the imports:

```ts
import { resolveBookingPrice } from '@/lib/pricing/models'
import { resolveDiscount } from '@/lib/pricing/redeem'
```

Change the service selection to read the new columns:

```ts
  const service = await prisma.coachService.findUnique({
    where: { id: parsed.data.serviceId },
    select: {
      id: true,
      title: true,
      priceCents: true,
      currency: true,
      pricingModel: true,
      minPriceCents: true,
      maxPriceCents: true,
      introPerClientLimit: true,
    },
  })
```

Then, before calling `createBooking`, resolve the price and the discount:

```ts
  const priced = resolveBookingPrice(
    {
      pricingModel: service.pricingModel,
      priceCents: service.priceCents,
      minPriceCents: service.minPriceCents,
      maxPriceCents: service.maxPriceCents,
    },
    parsed.data.chosenAmountCents ?? null
  )
  if (priced.status === 'REJECTED') {
    const message =
      priced.reason === 'BELOW_MINIMUM'
        ? 'Please choose an amount at or above this counselor’s minimum.'
        : priced.reason === 'ABOVE_MAXIMUM'
          ? 'Please choose an amount within this counselor’s range.'
          : 'Please choose what you would like to pay for this session.'
    return NextResponse.json({ error: message }, { status: 400 })
  }

  // A free consultation must not be bookable repeatedly.
  if (service.pricingModel === 'INTRO') {
    const priorIntros = await prisma.escrowTransaction.count({
      where: { subjectId: user.subjectId, serviceId: service.id },
    })
    if (priorIntros >= service.introPerClientLimit) {
      return NextResponse.json(
        { error: 'You have already booked this counselor’s introductory consultation.' },
        { status: 409 }
      )
    }
  }

  const discount = await resolveDiscount({
    code: parsed.data.discountCode ?? null,
    counselorId: parsed.data.counselorId,
    currency: service.currency,
    grossCents: priced.grossCents,
    subjectId: user.subjectId,
  })
  if (discount.error) {
    return NextResponse.json({ error: discount.error }, { status: 400 })
  }
```

And pass the new fields to `createBooking`:

```ts
      grossCents: priced.grossCents,
      discountCents: discount.discountCents,
      discountCodeId: discount.codeId,
```

removing the old `amountCents: Math.round(Number(service.price) * 100),` line.

- [ ] **Step 4: Verify**

```bash
npx tsc --noEmit
npm test
```

Expected: no type errors, all tests pass.

With the dev server running:

```bash
curl -s -o /dev/null -w '%{http_code}\n' -X POST http://localhost:3000/api/counseling/booking \
  -H 'Content-Type: application/json' -d '{"counselorId":"00000000-0000-0000-0000-000000000000","serviceId":"x","discountCode":"ANYTHING"}'
```

Expected: `401` — still closed to unauthenticated callers.

- [ ] **Step 5: Commit**

```bash
git add src/lib/pricing/redeem.ts src/lib/escrow/ledger.ts src/app/api/counseling/booking/route.ts
git commit -m "Apply pricing models and discounts at booking"
```

---

### Task 5: Counselor pricing routes

**Files:**
- Create: `src/app/api/counselor/services/[serviceId]/pricing/route.ts`
- Create: `src/app/api/counselor/discount-codes/route.ts`
- Create: `src/app/api/counselor/discount-codes/[codeId]/route.ts`
- Create: `src/app/api/counselor/quotes/route.ts`

**Interfaces:**
- Consumes: `hashScope` from `@/lib/escrow/scope`.
- Produces: `PUT /api/counselor/services/[serviceId]/pricing`, `GET`/`POST /api/counselor/discount-codes`, `PATCH`/`DELETE /api/counselor/discount-codes/[codeId]`, `POST /api/counselor/quotes`.

- [ ] **Step 1: Shared ownership helper**

Every route below needs the same check. Add to `src/lib/pricing/redeem.ts`:

```ts
/**
 * Resolves the signed-in user to their counselor row.
 *
 * Every counselor-facing pricing route authorises through this rather than
 * trusting an id in the request, so one counselor cannot edit another's
 * prices or codes.
 */
export async function counselorForEmail(
  email: string
): Promise<{ id: string; userId: string | null } | null> {
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true } })
  if (!user) return null
  return prisma.counselor.findUnique({
    where: { userId: user.id },
    select: { id: true, userId: true },
  })
}
```

- [ ] **Step 2: Service pricing route**

Create `src/app/api/counselor/services/[serviceId]/pricing/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'

const bodySchema = z
  .object({
    pricingModel: z.enum(['FIXED', 'SLIDING_SCALE', 'INTRO']),
    priceCents: z.number().int().min(0).max(100_000_00),
    minPriceCents: z.number().int().min(0).nullable().optional(),
    maxPriceCents: z.number().int().min(0).nullable().optional(),
    introPerClientLimit: z.number().int().min(1).max(5).optional(),
  })
  .refine(
    (v) =>
      v.pricingModel !== 'SLIDING_SCALE' ||
      (typeof v.minPriceCents === 'number' &&
        typeof v.maxPriceCents === 'number' &&
        v.minPriceCents <= v.maxPriceCents),
    { message: 'A sliding scale needs a minimum and a maximum, with the minimum lower.' }
  )

export async function PUT(req: Request, { params }: { params: Promise<{ serviceId: string }> }) {
  const { serviceId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid pricing' },
      { status: 400 }
    )
  }

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true },
  })
  const service = await prisma.coachService.findUnique({
    where: { id: serviceId },
    select: { id: true, profile: { select: { userId: true } } },
  })
  if (!service || service.profile.userId !== user?.id) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const updated = await prisma.coachService.update({
    where: { id: serviceId },
    data: {
      pricingModel: parsed.data.pricingModel,
      priceCents: parsed.data.priceCents,
      minPriceCents:
        parsed.data.pricingModel === 'SLIDING_SCALE' ? parsed.data.minPriceCents : null,
      maxPriceCents:
        parsed.data.pricingModel === 'SLIDING_SCALE' ? parsed.data.maxPriceCents : null,
      introPerClientLimit: parsed.data.introPerClientLimit ?? 1,
    },
    select: { id: true, pricingModel: true, priceCents: true },
  })

  return NextResponse.json(updated)
}
```

- [ ] **Step 3: Discount code routes**

Create `src/app/api/counselor/discount-codes/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import crypto from 'crypto'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { counselorForEmail } from '@/lib/pricing/redeem'

const bodySchema = z
  .object({
    /** Omitted for a private single-use code, which is generated. */
    code: z
      .string()
      .min(4)
      .max(40)
      .regex(/^[A-Za-z0-9_-]+$/, 'Letters, numbers, hyphens and underscores only.')
      .optional(),
    discountType: z.enum(['PERCENTAGE', 'FIXED_AMOUNT']),
    /** Basis points for PERCENTAGE, minor units for FIXED_AMOUNT. */
    discountValue: z.number().int().min(1),
    currency: z.string().length(3).optional(),
    maxRedemptions: z.number().int().min(1).max(100_000).default(100),
    perClientLimit: z.number().int().min(1).max(10).default(1),
    validFrom: z.string().datetime(),
    validUntil: z.string().datetime(),
    isSingleUse: z.boolean().default(false),
    note: z.string().max(200).optional(),
  })
  .refine((v) => v.discountType !== 'PERCENTAGE' || v.discountValue <= 10_000, {
    message: 'A percentage discount cannot exceed 100%.',
  })
  .refine((v) => v.discountType !== 'FIXED_AMOUNT' || !!v.currency, {
    message: 'A fixed-amount discount needs a currency.',
  })
  .refine((v) => new Date(v.validFrom) < new Date(v.validUntil), {
    message: 'The end date must be after the start date.',
  })

export async function GET() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const counselor = await counselorForEmail(session.user.email)
  if (!counselor) return NextResponse.json({ error: 'Not a counselor' }, { status: 403 })

  const codes = await prisma.discountCode.findMany({
    where: { ownerCounselorId: counselor.id },
    orderBy: { createdAt: 'desc' },
    include: { _count: { select: { redemptions: true } } },
  })
  return NextResponse.json({ codes })
}

export async function POST(req: Request) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const counselor = await counselorForEmail(session.user.email)
  if (!counselor) return NextResponse.json({ error: 'Not a counselor' }, { status: 403 })

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid code' },
      { status: 400 }
    )
  }

  // A private code is generated rather than chosen: a guessable one handed to
  // a single family is not private.
  const code = (
    parsed.data.code ?? `PV-${crypto.randomBytes(6).toString('hex').toUpperCase()}`
  ).toUpperCase()

  try {
    const created = await prisma.discountCode.create({
      data: {
        code,
        // Ownership comes from the session, never the request body.
        ownerType: 'COUNSELOR',
        ownerCounselorId: counselor.id,
        discountType: parsed.data.discountType,
        discountValue: parsed.data.discountValue,
        currency: parsed.data.discountType === 'FIXED_AMOUNT' ? parsed.data.currency : null,
        maxRedemptions: parsed.data.isSingleUse ? 1 : parsed.data.maxRedemptions,
        perClientLimit: parsed.data.perClientLimit,
        validFrom: new Date(parsed.data.validFrom),
        validUntil: new Date(parsed.data.validUntil),
        isSingleUse: parsed.data.isSingleUse,
        note: parsed.data.note ?? null,
      },
    })
    return NextResponse.json(created, { status: 201 })
  } catch {
    return NextResponse.json({ error: 'That code is already taken.' }, { status: 409 })
  }
}
```

Create `src/app/api/counselor/discount-codes/[codeId]/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { counselorForEmail } from '@/lib/pricing/redeem'

const patchSchema = z.object({ isActive: z.boolean() })

/** Owns-this-code check, used by both handlers below. */
async function ownedCode(email: string, codeId: string) {
  const counselor = await counselorForEmail(email)
  if (!counselor) return null
  const code = await prisma.discountCode.findUnique({
    where: { id: codeId },
    select: { id: true, ownerCounselorId: true },
  })
  if (!code || code.ownerCounselorId !== counselor.id) return null
  return code
}

export async function PATCH(req: Request, { params }: { params: Promise<{ codeId: string }> }) {
  const { codeId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const parsed = patchSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })

  const code = await ownedCode(session.user.email, codeId)
  if (!code) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  await prisma.discountCode.update({
    where: { id: codeId },
    data: { isActive: parsed.data.isActive },
  })
  return NextResponse.json({ ok: true })
}

/**
 * Deactivates rather than deletes.
 *
 * A code with redemptions is part of the financial record of those bookings,
 * so removing the row would orphan them.
 */
export async function DELETE(req: Request, { params }: { params: Promise<{ codeId: string }> }) {
  const { codeId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const code = await ownedCode(session.user.email, codeId)
  if (!code) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  await prisma.discountCode.update({ where: { id: codeId }, data: { isActive: false } })
  return NextResponse.json({ ok: true })
}
```

- [ ] **Step 4: Quote route**

Create `src/app/api/counselor/quotes/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { counselorForEmail } from '@/lib/pricing/redeem'
import { hashScope } from '@/lib/escrow/scope'

const bodySchema = z.object({
  clientEmail: z.string().email(),
  title: z.string().min(3).max(150),
  description: z.string().max(2000).optional(),
  amountCents: z.number().int().min(0).max(100_000_00),
  currency: z.string().length(3).default('USD'),
  includedDeliverables: z.string().min(20).max(4000),
  exclusions: z.string().min(10).max(4000),
  expiresInDays: z.number().int().min(1).max(60).default(14),
})

export async function POST(req: Request) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const counselor = await counselorForEmail(session.user.email)
  if (!counselor) return NextResponse.json({ error: 'Not a counselor' }, { status: 403 })

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid quote' },
      { status: 400 }
    )
  }

  // The quote is keyed on the client's subject token, not their user id.
  const client = await prisma.user.findUnique({
    where: { email: parsed.data.clientEmail },
    select: { subjectId: true },
  })
  if (!client?.subjectId) {
    return NextResponse.json(
      { error: 'No MyVow account found for that email address.' },
      { status: 404 }
    )
  }

  const quote = await prisma.serviceQuote.create({
    data: {
      counselorId: counselor.id,
      subjectId: client.subjectId,
      title: parsed.data.title,
      description: parsed.data.description ?? null,
      amountCents: parsed.data.amountCents,
      currency: parsed.data.currency,
      includedDeliverables: parsed.data.includedDeliverables,
      exclusions: parsed.data.exclusions,
      contentHash: hashScope(parsed.data.includedDeliverables, parsed.data.exclusions),
      expiresAt: new Date(Date.now() + parsed.data.expiresInDays * 86_400_000),
    },
    select: { id: true, title: true, amountCents: true, expiresAt: true },
  })

  return NextResponse.json(quote, { status: 201 })
}
```

- [ ] **Step 5: Verify**

```bash
npx tsc --noEmit
npm test
```

Then confirm each route is closed:

```bash
for p in \
  "counselor/services/abc/pricing" \
  "counselor/discount-codes" \
  "counselor/quotes"; do
  printf '%-40s %s\n' "$p" "$(curl -s -o /dev/null -w '%{http_code}' -X POST "http://localhost:3000/api/$p" -H 'Content-Type: application/json' -d '{}')"
done
```

Expected: `401` for each (the pricing route will report 405 for POST since it is PUT-only — that is fine; check it with `-X PUT` instead and expect 401).

- [ ] **Step 6: Commit**

```bash
git add src/lib/pricing/redeem.ts src/app/api/counselor/services src/app/api/counselor/discount-codes src/app/api/counselor/quotes
git commit -m "Add counselor pricing, discount code and quote routes"
```

---

### Task 6: Provider dashboard pricing page

**Files:**
- Create: `src/app/coach/provider-dashboard/pricing/page.tsx`
- Create: `src/components/coach/DiscountCodeList.tsx`
- Modify: `src/app/coach/provider-dashboard/layout.tsx` — add the nav link

**Interfaces:**
- Consumes: the routes from Task 5.
- Produces: the page at `/coach/provider-dashboard/pricing`.

- [ ] **Step 1: Add the nav link**

`src/app/coach/provider-dashboard/layout.tsx:28` holds a `navigation` array whose entries are `{ name, href, icon }` with `lucide-react` icons. Add `Tag` to the existing `lucide-react` import, then insert the Pricing entry immediately before `Earnings`, so the two money pages sit together:

```ts
  { name: 'MyVow AI', href: '/coach/provider-dashboard/ai', icon: Sparkles },
  { name: 'Pricing', href: '/coach/provider-dashboard/pricing', icon: Tag },
  { name: 'Earnings', href: '/coach/provider-dashboard/earnings', icon: DollarSign },
```

- [ ] **Step 3: Build the discount code list**

Create `src/components/coach/DiscountCodeList.tsx`:

```tsx
'use client'

import { useState } from 'react'

interface CodeRow {
  id: string
  code: string
  discountType: 'PERCENTAGE' | 'FIXED_AMOUNT'
  discountValue: number
  currency: string | null
  maxRedemptions: number
  currentRedemptions: number
  isActive: boolean
  isSingleUse: boolean
  validUntil: string
  note: string | null
}

/** Renders a code's value in the units it is actually stored in. */
function formatValue(row: CodeRow): string {
  return row.discountType === 'PERCENTAGE'
    ? `${(row.discountValue / 100).toFixed(row.discountValue % 100 === 0 ? 0 : 2)}% off`
    : `${row.currency ?? ''} ${(row.discountValue / 100).toFixed(2)} off`
}

export function DiscountCodeList({ initial }: { initial: CodeRow[] }) {
  const [rows, setRows] = useState(initial)
  const [busy, setBusy] = useState<string | null>(null)

  async function toggle(row: CodeRow) {
    setBusy(row.id)
    try {
      const res = await fetch(`/api/counselor/discount-codes/${row.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: !row.isActive }),
      })
      if (res.ok) {
        setRows((prev) =>
          prev.map((r) => (r.id === row.id ? { ...r, isActive: !r.isActive } : r))
        )
      }
    } finally {
      setBusy(null)
    }
  }

  if (rows.length === 0) {
    return (
      <p className="mt-3 text-sm text-slate-500">
        No codes yet. Create one to run a promotion, or generate a private code for a single
        family.
      </p>
    )
  }

  return (
    <table className="mt-3 w-full text-sm">
      <thead>
        <tr className="border-b text-left text-xs uppercase text-slate-500">
          <th className="py-2">Code</th>
          <th>Value</th>
          <th>Used</th>
          <th>Expires</th>
          <th>Status</th>
          <th />
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.id} className="border-b">
            <td className="py-2 font-mono">
              {row.code}
              {row.isSingleUse && (
                <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-600">
                  private
                </span>
              )}
              {row.note && <p className="text-xs text-slate-500">{row.note}</p>}
            </td>
            <td>{formatValue(row)}</td>
            <td>
              {row.currentRedemptions} / {row.maxRedemptions}
            </td>
            <td>{new Date(row.validUntil).toLocaleDateString()}</td>
            <td>
              <span className={row.isActive ? 'text-green-700' : 'text-slate-400'}>
                {row.isActive ? 'Active' : 'Off'}
              </span>
            </td>
            <td className="text-right">
              <button
                type="button"
                onClick={() => toggle(row)}
                disabled={busy === row.id}
                className="text-xs underline disabled:opacity-40"
              >
                {row.isActive ? 'Turn off' : 'Turn on'}
              </button>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
```

- [ ] **Step 4: Build the page**

Create `src/app/coach/provider-dashboard/pricing/page.tsx`:

```tsx
import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { DiscountCodeList } from '@/components/coach/DiscountCodeList'

export const metadata = { title: 'Pricing | MyVow Coach' }
export const dynamic = 'force-dynamic'

const MODEL_LABEL: Record<string, string> = {
  FIXED: 'Fixed price',
  SLIDING_SCALE: 'Sliding scale',
  INTRO: 'Introductory consultation',
}

export default async function PricingPage() {
  const session = await getServerSession(authOptions)
  const user = session?.user?.email
    ? await prisma.user.findUnique({
        where: { email: session.user.email },
        select: { id: true },
      })
    : null

  const counselor = user
    ? await prisma.counselor.findUnique({ where: { userId: user.id }, select: { id: true } })
    : null

  const services = user
    ? await prisma.coachService.findMany({
        where: { profile: { userId: user.id } },
        orderBy: { sortOrder: 'asc' },
        select: {
          id: true,
          title: true,
          priceCents: true,
          currency: true,
          pricingModel: true,
          minPriceCents: true,
          maxPriceCents: true,
          scopeAgreements: {
            where: { retiredAt: null },
            select: { id: true },
            take: 1,
          },
        },
      })
    : []

  const codes = counselor
    ? await prisma.discountCode.findMany({
        where: { ownerCounselorId: counselor.id },
        orderBy: { createdAt: 'desc' },
      })
    : []

  return (
    <div className="p-6">
      <h1 className="font-serif text-2xl">Pricing</h1>
      <p className="mt-2 max-w-2xl text-sm text-slate-600">
        Set what you charge and how. Discounts you offer come out of your share, not the
        platform&rsquo;s &mdash; so a code is yours to use as you see fit.
      </p>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="text-base">Your services</CardTitle>
        </CardHeader>
        <CardContent>
          {services.length === 0 ? (
            <p className="text-sm text-slate-500">
              You have no services listed yet. Add one from your profile to set a price.
            </p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-xs uppercase text-slate-500">
                  <th className="py-2">Service</th>
                  <th>Model</th>
                  <th>Price</th>
                  <th>Scope agreed</th>
                </tr>
              </thead>
              <tbody>
                {services.map((s) => (
                  <tr key={s.id} className="border-b">
                    <td className="py-2">{s.title}</td>
                    <td className="text-slate-600">{MODEL_LABEL[s.pricingModel]}</td>
                    <td>
                      {s.pricingModel === 'SLIDING_SCALE' && s.minPriceCents !== null
                        ? `${s.currency} ${(s.minPriceCents / 100).toFixed(2)}–${((s.maxPriceCents ?? 0) / 100).toFixed(2)}`
                        : `${s.currency} ${(s.priceCents / 100).toFixed(2)}`}
                    </td>
                    <td>
                      {s.scopeAgreements.length > 0 ? (
                        <span className="text-green-700">Yes</span>
                      ) : (
                        <span className="text-amber-700">
                          Not written &mdash; disputes have nothing to judge against
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="text-base">Discount codes</CardTitle>
        </CardHeader>
        <CardContent>
          <DiscountCodeList
            initial={codes.map((c) => ({
              id: c.id,
              code: c.code,
              discountType: c.discountType,
              discountValue: c.discountValue,
              currency: c.currency,
              maxRedemptions: c.maxRedemptions,
              currentRedemptions: c.currentRedemptions,
              isActive: c.isActive,
              isSingleUse: c.isSingleUse,
              validUntil: c.validUntil.toISOString(),
              note: c.note,
            }))}
          />
        </CardContent>
      </Card>
    </div>
  )
}
```

- [ ] **Step 5: Verify in the browser**

Start the dev server on port 3000 if one is not already running — never a second one.

```bash
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/coach/provider-dashboard/pricing
```

Expected: `307` redirect to `/auth/o/login` — the page is behind the coach portal guard.

Confirm `npx tsc --noEmit` is clean, which is the compile check the redirect prevents doing in the browser.

- [ ] **Step 6: Commit**

```bash
git add src/app/coach/provider-dashboard/pricing src/components/coach/DiscountCodeList.tsx src/app/coach/provider-dashboard/layout.tsx
git commit -m "Add the counselor pricing dashboard"
```

---

### Task 7: Accepting a quote

Task 5 lets a counselor send a quote. Nothing yet lets the client pay it, which leaves the feature half-built.

**Files:**
- Create: `src/lib/pricing/quotes.ts`
- Create: `src/app/api/counseling/quotes/[quoteId]/accept/route.ts`
- Test: `__tests__/pricing-quotes.test.ts`

**Interfaces:**
- Consumes: `createBooking` from `@/lib/escrow/ledger`; `stripeGateway` from `@/lib/escrow/stripe-gateway`.
- Produces: `canAcceptQuote(quote: AcceptableQuote, now: Date): QuoteAcceptVerdict` from `quotes.ts`; `POST /api/counseling/quotes/[quoteId]/accept`.

- [ ] **Step 1: Write the failing test**

Create `__tests__/pricing-quotes.test.ts`:

```ts
import { canAcceptQuote, type AcceptableQuote } from '@/lib/pricing/quotes'

const NOW = new Date('2026-09-01T12:00:00Z')

function quote(over: Partial<AcceptableQuote> = {}): AcceptableQuote {
  return {
    status: 'SENT',
    expiresAt: new Date('2026-09-10T00:00:00Z'),
    ...over,
  }
}

describe('canAcceptQuote', () => {
  it('accepts a live quote', () => {
    expect(canAcceptQuote(quote(), NOW)).toEqual({ status: 'OK' })
  })

  // Expiry is enforced here rather than by a scheduled sweep: an expired quote
  // has no consequence until somebody tries to pay it.
  it('rejects an expired quote', () => {
    expect(canAcceptQuote(quote({ expiresAt: new Date('2026-08-31T00:00:00Z') }), NOW)).toEqual({
      status: 'REJECTED',
      reason: 'QUOTE_EXPIRED',
    })
  })

  it('rejects a quote expiring exactly now', () => {
    expect(canAcceptQuote(quote({ expiresAt: NOW }), NOW).status).toBe('REJECTED')
  })

  it('rejects a quote already accepted', () => {
    expect(canAcceptQuote(quote({ status: 'ACCEPTED' }), NOW)).toEqual({
      status: 'REJECTED',
      reason: 'QUOTE_NOT_OPEN',
    })
  })

  it('rejects a withdrawn quote', () => {
    expect(canAcceptQuote(quote({ status: 'WITHDRAWN' }), NOW)).toEqual({
      status: 'REJECTED',
      reason: 'QUOTE_NOT_OPEN',
    })
  })
})
```

- [ ] **Step 2: Run the test and verify it fails**

Run: `npx jest __tests__/pricing-quotes.test.ts`
Expected: FAIL — `Cannot find module '@/lib/pricing/quotes'`

- [ ] **Step 3: Write the rule module**

Create `src/lib/pricing/quotes.ts`:

```ts
/**
 * Whether a bespoke quote can still be paid.
 *
 * Expiry is enforced at acceptance rather than by a scheduled sweep: an
 * expired quote has no consequence until somebody tries to pay it, so a job
 * that walked the table to mark them would be work with no effect.
 */
export interface AcceptableQuote {
  status: 'SENT' | 'ACCEPTED' | 'EXPIRED' | 'WITHDRAWN'
  expiresAt: Date
}

export type QuoteAcceptVerdict =
  | { status: 'OK' }
  | { status: 'REJECTED'; reason: 'QUOTE_EXPIRED' | 'QUOTE_NOT_OPEN' }

export function canAcceptQuote(quote: AcceptableQuote, now: Date): QuoteAcceptVerdict {
  if (quote.status !== 'SENT') return { status: 'REJECTED', reason: 'QUOTE_NOT_OPEN' }
  if (quote.expiresAt <= now) return { status: 'REJECTED', reason: 'QUOTE_EXPIRED' }
  return { status: 'OK' }
}
```

- [ ] **Step 4: Run the test and verify it passes**

Run: `npx jest __tests__/pricing-quotes.test.ts`
Expected: PASS.

- [ ] **Step 5: Write the acceptance route**

Create `src/app/api/counseling/quotes/[quoteId]/accept/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { canAcceptQuote } from '@/lib/pricing/quotes'
import { createBooking } from '@/lib/escrow/ledger'
import { stripeGateway } from '@/lib/escrow/stripe-gateway'

/**
 * Turns an accepted quote into an ordinary escrow booking.
 *
 * Deliberately reuses createBooking rather than inventing a parallel payment
 * path: a quote is a price, not a different kind of money, so it gets the same
 * escrow, the same dispute window and the same protections.
 */
export async function POST(req: Request, { params }: { params: Promise<{ quoteId: string }> }) {
  const { quoteId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const quote = await prisma.serviceQuote.findUnique({
    where: { id: quoteId },
    select: {
      id: true,
      status: true,
      expiresAt: true,
      subjectId: true,
      counselorId: true,
      title: true,
      amountCents: true,
      currency: true,
    },
  })
  if (!quote) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { subjectId: true },
  })
  // A quote is addressed to one person; nobody else may accept it.
  if (!user?.subjectId || user.subjectId !== quote.subjectId) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const verdict = canAcceptQuote(
    { status: quote.status, expiresAt: quote.expiresAt },
    new Date()
  )
  if (verdict.status === 'REJECTED') {
    return NextResponse.json(
      {
        error:
          verdict.reason === 'QUOTE_EXPIRED'
            ? 'This quote has expired. Ask your counselor to send a new one.'
            : 'This quote is no longer open.',
      },
      { status: 409 }
    )
  }

  const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'

  try {
    const { escrowId, checkoutUrl } = await createBooking({
      subjectId: user.subjectId,
      counselorId: quote.counselorId,
      // A quote is not tied to a listed service; its own deliverables and
      // exclusions were agreed when it was sent.
      serviceId: '',
      grossCents: quote.amountCents,
      discountCents: 0,
      discountCodeId: null,
      currency: quote.currency,
      productName: quote.title,
      clientEmail: session.user.email,
      successUrl: `${baseUrl}/counseling/booking/success?session={CHECKOUT_SESSION_ID}`,
      cancelUrl: `${baseUrl}/coach`,
      gateway: stripeGateway,
    })

    await prisma.serviceQuote.update({
      where: { id: quoteId },
      data: { status: 'ACCEPTED', acceptedEscrowId: escrowId },
    })

    return NextResponse.json({ escrowId, checkoutUrl }, { status: 201 })
  } catch (err) {
    console.error('[quote] acceptance failed', err)
    return NextResponse.json({ error: 'Could not start this booking.' }, { status: 500 })
  }
}
```

- [ ] **Step 6: Make `serviceId` optional in `createBooking`**

The quote path has no listed service. In `src/lib/escrow/ledger.ts`, change the input type's `serviceId: string` to `serviceId: string | null`, and replace:

```ts
  const scope = await activeScopeFor(input.serviceId)
```

with:

```ts
  // A quote carries its own agreed deliverables, so there is no listed
  // service to look a scope agreement up against.
  const scope = input.serviceId ? await activeScopeFor(input.serviceId) : null
```

and in the `create` call change `serviceId: input.serviceId,` to `serviceId: input.serviceId || null,`.

In the accept route above, change `serviceId: ''` to `serviceId: null`.

- [ ] **Step 7: Verify**

```bash
npx tsc --noEmit
npm test
```

Then:

```bash
curl -s -o /dev/null -w '%{http_code}\n' -X POST \
  http://localhost:3000/api/counseling/quotes/00000000-0000-0000-0000-000000000000/accept
```

Expected: `401`.

- [ ] **Step 8: Commit**

```bash
git add src/lib/pricing/quotes.ts src/app/api/counseling/quotes __tests__/pricing-quotes.test.ts src/lib/escrow/ledger.ts
git commit -m "Let clients accept a bespoke quote"
```

---

## Verification checklist

- [ ] `npm test` — all suites pass, including the `OWNER_MISMATCH` regression across every counselor pairing
- [ ] `npx tsc --noEmit` — no type errors
- [ ] `npm run db:check` — migration history rebuilds the schema exactly
- [ ] `npm run prices:backfill` run twice reports `converted: 0` the second time
- [ ] A 100% discount produces a zero-value booking, not a negative one
- [ ] A sliding-scale amount below the minimum is rejected, not clamped
- [ ] Every counselor pricing route returns 401 unauthenticated
- [ ] `/coach/provider-dashboard/pricing` redirects to the coach portal login
- [ ] An expired quote cannot be accepted
- [ ] A quote can only be accepted by the client it was addressed to
- [ ] No `EscrowStatus` value or state-machine edge changed — that is C2b
