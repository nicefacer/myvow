# Packages & Retainers Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let counselors sell a course of sessions or an ongoing monthly arrangement, without changing the escrow state machine.

**Architecture:** A package is one payment creating N ordinary escrow rows, each with the full existing lifecycle. A retainer period is one ordinary escrow whose completion timestamps are set to the period end, so the existing auto-release and dispute rules do the work unchanged. Split arithmetic and ROSCA consent validation are pure modules Jest exercises directly.

**Tech Stack:** Next.js 15 (App Router), Prisma 5 + PostgreSQL, TypeScript 5, Jest 29, Zod 3, Stripe Node SDK 14.

**Spec:** `docs/superpowers/specs/2026-09-01-packages-and-retainers-design.md`

## Global Constraints

- **`EscrowStatus` gains no value and `LEGAL_TRANSITIONS` gains no edge.** This is the promise C2b was split out to keep, and a test enforces it. If a task appears to need a new state, stop and raise it.
- **Money is integer minor units.** Reuse `splitFee` from `@/lib/escrow/money`.
- **Package split: `floor(total / N)` per session, last session absorbs the remainder**, so parts sum to exactly the total.
- **Refunds resolve to `gatewaySourceRef ?? gatewayPaymentRef`.** Child escrows carry a synthetic `<realRef>#<index>`, which would not resolve at Stripe.
- **Unused sessions never expire and are refundable.**
- **ROSCA:** disclosure before the payment field; a separate affirmative consent for auto-renewal only, never bundled with terms of service; the exact text, its hash, timestamp, IP and user agent stored on the subscription row; cancellation in one call with no retention interstitial.
- **A retainer escrow sets `counselorCompletedAt = periodEnd` and `autoReleaseAt = periodEnd` at creation.** That is what makes the existing rules work untouched.
- **No Stripe credentials exist in this repo.** Say plainly what is unverified rather than implying verification that did not happen.
- Follow existing conventions: `@/` alias, `@@map()` snake_case, `@db.Timestamptz(6)`, `@db.Uuid` for new keys, `///` comments explaining *why*.
- Schema changes follow `docs/schema-changes.md`. `npm run db:check` after the migration.
- Commit after every task. `npm test` before each commit.

---

### Task 1: Package split arithmetic and the state-machine guard

Two pure things: how a package total divides across sessions, and the test that pins the boundary this whole subsystem was designed around.

**Files:**
- Create: `src/lib/pricing/packages.ts`
- Test: `__tests__/pricing-packages.test.ts`
- Test: `__tests__/escrow-state-boundary.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `splitPackage(totalCents: number, sessionCount: number): number[]`

- [ ] **Step 1: Write the failing tests**

Create `__tests__/pricing-packages.test.ts`:

```ts
import { splitPackage } from '@/lib/pricing/packages'

describe('splitPackage', () => {
  it('divides evenly when it can', () => {
    expect(splitPackage(60000, 6)).toEqual([10000, 10000, 10000, 10000, 10000, 10000])
  })

  it('gives the remainder to the last session', () => {
    // 10000 / 3 = 3333.33; the last session carries the extra cent.
    expect(splitPackage(10000, 3)).toEqual([3333, 3333, 3334])
  })

  it('the parts always sum to the total', () => {
    for (let total = 0; total <= 3000; total += 7) {
      for (const n of [1, 2, 3, 4, 6, 8, 12]) {
        const parts = splitPackage(total, n)
        expect(parts).toHaveLength(n)
        expect(parts.reduce((a, b) => a + b, 0)).toBe(total)
        for (const p of parts) expect(p).toBeGreaterThanOrEqual(0)
      }
    }
  })

  it('handles a free package', () => {
    expect(splitPackage(0, 4)).toEqual([0, 0, 0, 0])
  })

  it('handles a single-session package', () => {
    expect(splitPackage(12345, 1)).toEqual([12345])
  })

  it('handles a total smaller than the session count', () => {
    // 2 cents across 5 sessions: four get nothing, the last gets both.
    expect(splitPackage(2, 5)).toEqual([0, 0, 0, 0, 2])
  })

  it('rejects a nonsensical session count', () => {
    expect(() => splitPackage(1000, 0)).toThrow()
    expect(() => splitPackage(1000, -1)).toThrow()
    expect(() => splitPackage(1000, 2.5)).toThrow()
  })

  it('rejects non-integer money', () => {
    expect(() => splitPackage(1000.5, 2)).toThrow()
  })
})
```

Create `__tests__/escrow-state-boundary.test.ts`:

```ts
import { canTransition, type EscrowStatusName } from '@/lib/escrow/state'

/**
 * C2b was split out of C2a on the promise that packages and retainers would
 * need no change to the escrow state machine. This is that promise, written
 * down. If it fails, the design has drifted and the reason for the split is
 * gone.
 */
describe('escrow state machine boundary', () => {
  const EXPECTED: EscrowStatusName[] = [
    'PENDING_PAYMENT',
    'HELD',
    'DISPUTED',
    'RELEASED',
    'PARTIALLY_REFUNDED',
    'REFUNDED',
    'CHARGED_BACK',
  ]

  const EXPECTED_EDGES: [EscrowStatusName, EscrowStatusName][] = [
    ['PENDING_PAYMENT', 'HELD'],
    ['HELD', 'RELEASED'],
    ['HELD', 'DISPUTED'],
    ['HELD', 'REFUNDED'],
    ['DISPUTED', 'RELEASED'],
    ['DISPUTED', 'PARTIALLY_REFUNDED'],
    ['DISPUTED', 'REFUNDED'],
    ['RELEASED', 'CHARGED_BACK'],
    ['PARTIALLY_REFUNDED', 'CHARGED_BACK'],
  ]

  it('REGRESSION: the legal edge set is exactly what C1 shipped', () => {
    for (const from of EXPECTED) {
      for (const to of EXPECTED) {
        const expected = EXPECTED_EDGES.some(([f, t]) => f === from && t === to)
        expect(canTransition(from, to)).toBe(expected)
      }
    }
  })

  it('REGRESSION: no PARTIALLY_RELEASED state was introduced', () => {
    expect(canTransition('HELD', 'PARTIALLY_RELEASED' as EscrowStatusName)).toBe(false)
  })
})
```

- [ ] **Step 2: Run the tests and verify the first fails**

Run: `npx jest __tests__/pricing-packages.test.ts __tests__/escrow-state-boundary.test.ts`
Expected: `pricing-packages` FAILS with `Cannot find module '@/lib/pricing/packages'`; `escrow-state-boundary` PASSES already, which is the point — it is a guard, not a driver.

- [ ] **Step 3: Write the implementation**

Create `src/lib/pricing/packages.ts`:

```ts
/**
 * How a package total divides across its sessions.
 *
 * Pure, and exhaustively tested, because this is money being split N ways and
 * a rounding error here is a rounding error in somebody's payout.
 *
 * The last session absorbs the remainder, so the parts always sum to exactly
 * what was charged -- the same discipline splitFee uses, where the counselor
 * takes the rounding rather than letting a cent vanish.
 */
export function splitPackage(totalCents: number, sessionCount: number): number[] {
  if (!Number.isInteger(totalCents) || totalCents < 0) {
    throw new Error(`totalCents must be a non-negative integer, got ${totalCents}`)
  }
  if (!Number.isInteger(sessionCount) || sessionCount < 1) {
    throw new Error(`sessionCount must be a positive integer, got ${sessionCount}`)
  }

  const base = Math.floor(totalCents / sessionCount)
  const parts = Array<number>(sessionCount).fill(base)
  // Everything the floor divisions left behind goes to the final session.
  parts[sessionCount - 1] = totalCents - base * (sessionCount - 1)
  return parts
}
```

- [ ] **Step 4: Run the tests and verify both pass**

Run: `npx jest __tests__/pricing-packages.test.ts __tests__/escrow-state-boundary.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/pricing/packages.ts __tests__/pricing-packages.test.ts __tests__/escrow-state-boundary.test.ts
git commit -m "Add package split arithmetic and the state-machine boundary guard"
```

---

### Task 2: ROSCA consent validation

**Files:**
- Create: `src/lib/pricing/rosca.ts`
- Test: `__tests__/pricing-rosca.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `hashTerms(text: string): string`
  - `buildRetainerTerms(input: { counselorName: string; monthlyPriceCents: number; currency: string }): string`
  - `type ConsentRejectionReason = 'NO_TERMS_SNAPSHOT' | 'HASH_MISMATCH' | 'NOT_ACKNOWLEDGED'`
  - `validateRetainerConsent(input: { termsText: string; termsHash: string; acknowledged: boolean }): { status: 'OK' } | { status: 'REJECTED'; reason: ConsentRejectionReason }`

- [ ] **Step 1: Write the failing test**

Create `__tests__/pricing-rosca.test.ts`:

```ts
import {
  hashTerms,
  buildRetainerTerms,
  validateRetainerConsent,
} from '@/lib/pricing/rosca'

const terms = buildRetainerTerms({
  counselorName: 'Grace Adeyemi',
  monthlyPriceCents: 24000,
  currency: 'USD',
})

describe('buildRetainerTerms', () => {
  // FTC ROSCA requires the material terms to be disclosed clearly before
  // billing information is collected. Each of these is one of them.
  it('states the price', () => {
    expect(terms).toContain('240.00')
  })

  it('states that it renews automatically', () => {
    expect(terms.toLowerCase()).toContain('automatically')
  })

  it('states the billing frequency', () => {
    expect(terms.toLowerCase()).toContain('every month')
  })

  it('says how to cancel', () => {
    expect(terms.toLowerCase()).toContain('cancel')
  })

  it('says when cancellation takes effect', () => {
    expect(terms.toLowerCase()).toContain('end of the period')
  })

  it('names the counselor', () => {
    expect(terms).toContain('Grace Adeyemi')
  })
})

describe('hashTerms', () => {
  it('is stable', () => {
    expect(hashTerms(terms)).toBe(hashTerms(terms))
  })

  it('produces a 64-character hex digest', () => {
    expect(hashTerms(terms)).toMatch(/^[0-9a-f]{64}$/)
  })

  it('changes when a single character changes', () => {
    expect(hashTerms(terms)).not.toBe(hashTerms(terms + ' '))
  })
})

describe('validateRetainerConsent', () => {
  it('accepts a matching, acknowledged snapshot', () => {
    expect(
      validateRetainerConsent({ termsText: terms, termsHash: hashTerms(terms), acknowledged: true })
    ).toEqual({ status: 'OK' })
  })

  // Without the evidence there is no defensible consent, so the subscription
  // must not be creatable.
  it('rejects an empty snapshot', () => {
    expect(
      validateRetainerConsent({ termsText: '', termsHash: hashTerms(''), acknowledged: true })
    ).toEqual({ status: 'REJECTED', reason: 'NO_TERMS_SNAPSHOT' })
  })

  it('rejects a snapshot whose hash does not match', () => {
    expect(
      validateRetainerConsent({ termsText: terms, termsHash: 'deadbeef', acknowledged: true })
    ).toEqual({ status: 'REJECTED', reason: 'HASH_MISMATCH' })
  })

  it('rejects an unacknowledged subscription', () => {
    expect(
      validateRetainerConsent({ termsText: terms, termsHash: hashTerms(terms), acknowledged: false })
    ).toEqual({ status: 'REJECTED', reason: 'NOT_ACKNOWLEDGED' })
  })
})
```

- [ ] **Step 2: Run the test and verify it fails**

Run: `npx jest __tests__/pricing-rosca.test.ts`
Expected: FAIL — `Cannot find module '@/lib/pricing/rosca'`

- [ ] **Step 3: Write the implementation**

Create `src/lib/pricing/rosca.ts`:

```ts
import crypto from 'crypto'

/**
 * Auto-renewal disclosure and consent evidence.
 *
 * A recurring retainer makes MyVow a negative-option seller under the
 * Restore Online Shoppers' Confidence Act. That imposes three obligations
 * this module serves: disclose the material terms clearly BEFORE billing
 * information is collected, obtain express informed consent separate from any
 * other agreement, and be able to prove both afterwards.
 *
 * The terms are snapshotted as text onto the subscriber's own row rather than
 * referenced from a versioned table, because the obligation is to prove what
 * THIS customer saw.
 */

export function hashTerms(text: string): string {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex')
}

/**
 * The disclosure a client reads before the payment field appears.
 *
 * Every sentence here is load-bearing: price, frequency, that renewal is
 * automatic, how to stop it, and when stopping takes effect.
 */
export function buildRetainerTerms(input: {
  counselorName: string
  monthlyPriceCents: number
  currency: string
}): string {
  const amount = `${input.currency} ${(input.monthlyPriceCents / 100).toFixed(2)}`
  return [
    `You are starting a monthly arrangement with ${input.counselorName}.`,
    '',
    `You will be charged ${amount} today and then ${amount} automatically every month,`,
    'on the same date, until you cancel. There is no minimum term.',
    '',
    'You can cancel at any time from your account, in one step, without contacting',
    'anyone. Cancelling stops all future charges. It takes effect at the end of the',
    'period you have already paid for, so you keep the time you have bought.',
    '',
    'If something goes wrong in a given month, you can raise it with us at any point',
    'during that month, before the payment reaches your counselor.',
  ].join('\n')
}

export type ConsentRejectionReason = 'NO_TERMS_SNAPSHOT' | 'HASH_MISMATCH' | 'NOT_ACKNOWLEDGED'

export function validateRetainerConsent(input: {
  termsText: string
  termsHash: string
  acknowledged: boolean
}): { status: 'OK' } | { status: 'REJECTED'; reason: ConsentRejectionReason } {
  if (!input.termsText.trim()) {
    return { status: 'REJECTED', reason: 'NO_TERMS_SNAPSHOT' }
  }
  if (hashTerms(input.termsText) !== input.termsHash) {
    return { status: 'REJECTED', reason: 'HASH_MISMATCH' }
  }
  if (!input.acknowledged) {
    return { status: 'REJECTED', reason: 'NOT_ACKNOWLEDGED' }
  }
  return { status: 'OK' }
}
```

- [ ] **Step 4: Run the test and verify it passes**

Run: `npx jest __tests__/pricing-rosca.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/pricing/rosca.ts __tests__/pricing-rosca.test.ts
git commit -m "Add ROSCA disclosure and consent validation"
```

---

### Task 3: Schema and migration

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/20260904000000_add_packages_and_retainers/migration.sql`

**Interfaces:**
- Consumes: existing `CoachService`, `Counselor`, `EscrowTransaction`, `PricingModel`.
- Produces: enums `PackagePurchaseStatus`, `RetainerStatus`; models `PackagePurchase`, `RetainerSubscription`; new columns on `CoachService` and `EscrowTransaction`; `PricingModel` gains `PACKAGE` and `RETAINER`.

- [ ] **Step 1: Extend the existing models**

In `prisma/schema.prisma`, add two values to `PricingModel`:

```prisma
enum PricingModel {
  FIXED
  SLIDING_SCALE
  INTRO
  PACKAGE
  RETAINER
}
```

In `model CoachService`, immediately after `introPerClientLimit`, add:

```prisma
  /// How many sessions a PACKAGE contains. priceCents is the total for all of
  /// them, not the per-session rate.
  packageSessionCount Int?
```

In `model EscrowTransaction`, immediately after `gatewayRefundRef`, add:

```prisma
  /// Set on the children of a package purchase. Their own gatewayPaymentRef is
  /// synthetic (`<realRef>#<index>`) so the unique constraint holds, which
  /// means a refund has to be issued against the real one instead.
  gatewaySourceRef String? @db.VarChar(100)

  packagePurchaseId   String?          @db.Uuid
  packagePurchase     PackagePurchase? @relation(fields: [packagePurchaseId], references: [id], onDelete: Restrict)
  /// 1-based position within the package.
  packageSessionIndex Int?

  retainerSubscriptionId String?              @db.Uuid
  retainerSubscription   RetainerSubscription? @relation(fields: [retainerSubscriptionId], references: [id], onDelete: Restrict)
  retainerPeriodStart    DateTime?            @db.Timestamptz(6)
  retainerPeriodEnd      DateTime?            @db.Timestamptz(6)
```

and add to its index block:

```prisma
  @@index([packagePurchaseId, packageSessionIndex])
  @@index([retainerSubscriptionId])
```

In `model Counselor`, add to the relation block:

```prisma
  packagePurchases PackagePurchase[]
  retainers        RetainerSubscription[]
```

In `model CoachService`, add to the relation block beside `escrows`:

```prisma
  packagePurchases PackagePurchase[]
  retainers        RetainerSubscription[]
```

- [ ] **Step 2: Add the new models**

Append to `prisma/schema.prisma`:

```prisma
enum PackagePurchaseStatus {
  PENDING_PAYMENT
  ACTIVE
  FULLY_DRAWN
  REFUNDED
}

enum RetainerStatus {
  ACTIVE
  CANCELED
  PAST_DUE
}

/// One purchase of a course of sessions.
///
/// Holds the single real gateway reference; the N escrow rows beneath it each
/// hold one session's share and run the ordinary escrow lifecycle, so a client
/// unhappy with session three can dispute it while the rest proceed. That is
/// why this is not one escrow released in parts: DisputeClaim.escrowId is
/// unique, and a single-escrow package would have nowhere to put that claim.
model PackagePurchase {
  id String @id @default(uuid()) @db.Uuid

  /// Pseudonymous proxy token, matching User.subjectId. No FK, by design.
  subjectId String @db.Uuid

  counselorId String    @db.Uuid
  counselor   Counselor @relation(fields: [counselorId], references: [id], onDelete: Restrict)

  serviceId String
  service   CoachService @relation(fields: [serviceId], references: [id], onDelete: Restrict)

  sessionCount Int
  totalCents   Int
  currency     String @db.VarChar(3)

  /// The real gateway reference for the single charge. Children carry
  /// `<this>#<index>`.
  gatewayPaymentRef String @unique @db.VarChar(100)

  status PackagePurchaseStatus @default(PENDING_PAYMENT)

  sessions EscrowTransaction[]

  createdAt DateTime @default(now()) @db.Timestamptz(6)
  updatedAt DateTime @updatedAt @db.Timestamptz(6)

  @@index([subjectId, status])
  @@index([counselorId, status])
  @@map("package_purchases")
}

/// An ongoing monthly arrangement.
///
/// Each billing period produces one ordinary escrow whose completion
/// timestamps are set to the period end, so the existing auto-release fires at
/// period close and the client can dispute throughout the month -- no new
/// escrow state required.
///
/// The consent columns are ROSCA evidence. They store the exact text the
/// subscriber saw rather than pointing at a versioned document, because the
/// obligation is to prove what THIS customer agreed to.
model RetainerSubscription {
  id String @id @default(uuid()) @db.Uuid

  /// Pseudonymous proxy token. No FK, by design.
  subjectId String @db.Uuid

  counselorId String    @db.Uuid
  counselor   Counselor @relation(fields: [counselorId], references: [id], onDelete: Restrict)

  serviceId String
  service   CoachService @relation(fields: [serviceId], references: [id], onDelete: Restrict)

  monthlyPriceCents Int
  currency          String @db.VarChar(3)

  stripeSubscriptionId String @unique @db.VarChar(100)

  status RetainerStatus @default(ACTIVE)

  currentPeriodStart DateTime? @db.Timestamptz(6)
  currentPeriodEnd   DateTime? @db.Timestamptz(6)

  canceledAt         DateTime? @db.Timestamptz(6)
  /// Always the end of a paid-for period, never earlier: the client keeps the
  /// time they have already bought.
  cancelEffectiveAt  DateTime? @db.Timestamptz(6)

  /// ROSCA evidence: the exact disclosure text shown before the payment field.
  consentTermsText  String
  consentTermsHash  String   @db.VarChar(64)
  consentedAt       DateTime @db.Timestamptz(6)
  consentIpAddress  String?  @db.VarChar(45)
  consentUserAgent  String?  @db.VarChar(300)

  periods EscrowTransaction[]

  createdAt DateTime @default(now()) @db.Timestamptz(6)
  updatedAt DateTime @updatedAt @db.Timestamptz(6)

  @@index([subjectId, status])
  @@index([counselorId, status])
  @@map("retainer_subscriptions")
}
```

- [ ] **Step 3: Generate and apply the migration**

Follow `docs/schema-changes.md`. Create the shadow database, generate the diff into `prisma/migrations/20260904000000_add_packages_and_retainers/migration.sql`, and prepend:

```sql
-- Session packages and monthly retainers.
--
-- Neither changes the escrow state machine, which is the whole point. A
-- package is N ordinary escrow rows sharing one charge; a retainer period is
-- one ordinary escrow whose completion timestamps are set to the period end,
-- so the existing auto-release and dispute rules apply untouched.
--
-- escrow_transactions.gatewaySourceRef exists because a child's own
-- gatewayPaymentRef is synthetic (`<realRef>#<index>`) to satisfy the unique
-- constraint, and a refund issued against that would not resolve at Stripe.
```

Then:

```bash
npx prisma migrate deploy
npx prisma generate
npm run db:check
```

Expected: applies cleanly, no drift. If `prisma generate` fails with `EPERM` on Windows, stop the dev server first — it holds the query engine DLL.

- [ ] **Step 4: Commit**

```bash
git add prisma/schema.prisma prisma/migrations
git commit -m "Add package purchase and retainer subscription schema"
```

---

### Task 4: Package purchase and drawdown

**Files:**
- Create: `src/lib/pricing/package-ledger.ts`
- Modify: `src/lib/escrow/ledger.ts` — `refundEscrow` resolves the source ref
- Modify: `src/app/api/webhooks/stripe/route.ts`

**Interfaces:**
- Consumes: `splitPackage` from `@/lib/pricing/packages`; `activePlatformFeeBps`, `refundEscrow` from `@/lib/escrow/ledger`; `splitFee` from `@/lib/escrow/money`; `PaymentGatewayAdapter` from `@/lib/escrow/gateway`.
- Produces:
  - `createPackagePurchase(input): Promise<{ purchaseId: string; checkoutUrl: string }>`
  - `materializePackageSessions(purchaseId: string): Promise<number>`
  - `refundUnusedSessions(input: { purchaseId: string; gateway: PaymentGatewayAdapter }): Promise<{ refundedSessions: number; refundedCents: number }>`

- [ ] **Step 1: Make refunds resolve the real reference**

In `src/lib/escrow/ledger.ts`, inside `refundEscrow`, add `gatewaySourceRef: true` to the `select`, and change the refund call from:

```ts
  const { refundRef } = await input.gateway.refundToClient({
    paymentRef: escrow.gatewayPaymentRef,
```

to:

```ts
  const { refundRef } = await input.gateway.refundToClient({
    // A package child's own reference is synthetic (`<realRef>#<index>`) so the
    // unique constraint holds; the refund has to go against the real charge.
    paymentRef: escrow.gatewaySourceRef ?? escrow.gatewayPaymentRef,
```

- [ ] **Step 2: Write the package ledger**

Create `src/lib/pricing/package-ledger.ts`:

```ts
import { PrismaClient } from '@prisma/client'
import { splitPackage } from '@/lib/pricing/packages'
import { splitFee } from '@/lib/escrow/money'
import { activePlatformFeeBps, refundEscrow } from '@/lib/escrow/ledger'
import type { PaymentGatewayAdapter } from '@/lib/escrow/gateway'

const prisma = new PrismaClient()

/**
 * Buys a course of sessions.
 *
 * One charge, then N ordinary escrow rows -- created only once payment
 * confirms, so an abandoned checkout leaves nothing to reconcile.
 */
export async function createPackagePurchase(input: {
  subjectId: string
  counselorId: string
  serviceId: string
  sessionCount: number
  totalCents: number
  currency: string
  productName: string
  clientEmail: string
  successUrl: string
  cancelUrl: string
  gateway: PaymentGatewayAdapter
}): Promise<{ purchaseId: string; checkoutUrl: string }> {
  const counselor = await prisma.counselor.findUnique({
    where: { id: input.counselorId },
    select: { isApproved: true, payoutsEnabled: true },
  })
  if (!counselor) throw new Error(`Unknown counselor ${input.counselorId}`)
  if (!counselor.isApproved) throw new Error('Counselor is not approved')
  if (!counselor.payoutsEnabled) {
    throw new Error('Counselor has not completed payout onboarding')
  }

  const purchase = await prisma.packagePurchase.create({
    data: {
      subjectId: input.subjectId,
      counselorId: input.counselorId,
      serviceId: input.serviceId,
      sessionCount: input.sessionCount,
      totalCents: input.totalCents,
      currency: input.currency,
      gatewayPaymentRef: `pending_${crypto.randomUUID()}`,
    },
    select: { id: true },
  })

  const { checkoutUrl, paymentRef } = await input.gateway.createCheckout({
    escrowId: purchase.id,
    amountCents: input.totalCents,
    currency: input.currency,
    productName: input.productName,
    clientEmail: input.clientEmail,
    successUrl: input.successUrl,
    cancelUrl: input.cancelUrl,
    // Routes the webhook to the package branch rather than the single-booking
    // one. See CheckoutRequest.kind.
    kind: 'counseling_package',
  })

  await prisma.packagePurchase.update({
    where: { id: purchase.id },
    data: { gatewayPaymentRef: paymentRef },
  })

  return { purchaseId: purchase.id, checkoutUrl }
}

/**
 * Creates the session escrows once payment confirms.
 *
 * Idempotent: if rows already exist for this purchase it does nothing and
 * returns 0, so a redelivered webhook cannot double the sessions.
 */
export async function materializePackageSessions(purchaseId: string): Promise<number> {
  const purchase = await prisma.packagePurchase.findUnique({
    where: { id: purchaseId },
    select: {
      id: true,
      subjectId: true,
      counselorId: true,
      serviceId: true,
      sessionCount: true,
      totalCents: true,
      currency: true,
      gatewayPaymentRef: true,
      status: true,
    },
  })
  if (!purchase) throw new Error(`Unknown package purchase ${purchaseId}`)

  const existing = await prisma.escrowTransaction.count({
    where: { packagePurchaseId: purchase.id },
  })
  if (existing > 0) return 0

  const feeBps = await activePlatformFeeBps(purchase.counselorId)
  const parts = splitPackage(purchase.totalCents, purchase.sessionCount)

  await prisma.$transaction(async (tx) => {
    for (const [index, sessionCents] of parts.entries()) {
      const { platformTakeCents, counselorPayoutCents } = splitFee(sessionCents, feeBps)
      await tx.escrowTransaction.create({
        data: {
          subjectId: purchase.subjectId,
          counselorId: purchase.counselorId,
          serviceId: purchase.serviceId,
          sourceCurrency: purchase.currency,
          targetCurrency: purchase.currency,
          grossAmountSourceCents: sessionCents,
          grossAmountTargetCents: sessionCents,
          platformFeeBps: feeBps,
          platformTakeCents,
          counselorPayoutCents,
          // Synthetic so the unique constraint holds; gatewaySourceRef keeps
          // the real one for refunds.
          gatewayPaymentRef: `${purchase.gatewayPaymentRef}#${index + 1}`,
          gatewaySourceRef: purchase.gatewayPaymentRef,
          packagePurchaseId: purchase.id,
          packageSessionIndex: index + 1,
          // Payment has already confirmed, so these open as HELD rather than
          // going through PENDING_PAYMENT individually.
          status: 'HELD',
        },
      })
    }

    await tx.packagePurchase.update({
      where: { id: purchase.id },
      data: { status: 'ACTIVE' },
    })
  })

  return parts.length
}

/**
 * Refunds every session not yet delivered.
 *
 * Unused sessions never expire and are refundable on request: several states
 * treat prepaid service contracts as carrying cancellation rights, and holding
 * money for counseling that never happened is indefensible regardless.
 *
 * Delivered and disputed sessions are left alone.
 */
export async function refundUnusedSessions(input: {
  purchaseId: string
  gateway: PaymentGatewayAdapter
}): Promise<{ refundedSessions: number; refundedCents: number }> {
  const unused = await prisma.escrowTransaction.findMany({
    where: {
      packagePurchaseId: input.purchaseId,
      status: 'HELD',
      counselorCompletedAt: null,
    },
    select: { id: true, grossAmountSourceCents: true },
    orderBy: { packageSessionIndex: 'asc' },
  })

  let refundedCents = 0
  for (const session of unused) {
    await refundEscrow({
      escrowId: session.id,
      refundBps: 10_000,
      action: 'PACKAGE_UNUSED_REFUND',
      // The client asks for their own unused sessions back; this is not an
      // administrative intervention.
      actorClass: 'CLIENT',
      gateway: input.gateway,
    })
    refundedCents += session.grossAmountSourceCents
  }

  if (unused.length > 0) {
    await prisma.packagePurchase.update({
      where: { id: input.purchaseId },
      data: { status: 'REFUNDED' },
    })
  }

  return { refundedSessions: unused.length, refundedCents }
}
```

Add `import crypto from 'crypto'` at the top if the compiler asks for it.

- [ ] **Step 3: Handle the package webhook**

In `src/app/api/webhooks/stripe/route.ts`, add the import:

```ts
import { materializePackageSessions } from '@/lib/pricing/package-ledger'
```

Inside `case 'checkout.session.completed':`, alongside the existing `counseling_escrow` branch, add:

```ts
      if (session.metadata?.type === 'counseling_package' && session.metadata.purchaseId) {
        // Idempotent: materializePackageSessions returns 0 without writing if
        // the sessions already exist, so a redelivered event cannot double them.
        await materializePackageSessions(session.metadata.purchaseId)
      }
```

The package checkout must carry that metadata. In `src/lib/escrow/stripe-gateway.ts`, `createCheckout` currently hardcodes `type: 'counseling_escrow'`. Add an optional discriminator to `CheckoutRequest` in `src/lib/escrow/gateway.ts`:

```ts
export interface CheckoutRequest {
  escrowId: string
  amountCents: number
  currency: string
  productName: string
  clientEmail: string
  successUrl: string
  cancelUrl: string
  /** Which webhook branch handles this. Defaults to a single-session booking. */
  kind?: 'counseling_escrow' | 'counseling_package'
}
```

and in `stripe-gateway.ts` change the metadata line to:

```ts
      metadata:
        req.kind === 'counseling_package'
          ? { type: 'counseling_package', purchaseId: req.escrowId }
          : { type: 'counseling_escrow', escrowId: req.escrowId },
```

- [ ] **Step 4: Verify**

```bash
npx tsc --noEmit
npm test
```

Expected: no type errors, all tests pass including the state-machine boundary guard.

- [ ] **Step 5: Commit**

```bash
git add src/lib/pricing/package-ledger.ts src/lib/escrow/ledger.ts src/lib/escrow/gateway.ts src/lib/escrow/stripe-gateway.ts src/app/api/webhooks/stripe/route.ts
git commit -m "Add package purchase, drawdown and unused-session refunds"
```

---

### Task 5: Retainer subscriptions

**Files:**
- Create: `src/lib/pricing/retainer-ledger.ts`
- Modify: `src/lib/escrow/gateway.ts` — subscription methods
- Modify: `src/lib/escrow/stripe-gateway.ts`
- Modify: `src/app/api/webhooks/stripe/route.ts`

**Interfaces:**
- Consumes: `validateRetainerConsent`, `buildRetainerTerms`, `hashTerms` from `@/lib/pricing/rosca`; `activePlatformFeeBps` from `@/lib/escrow/ledger`; `splitFee` from `@/lib/escrow/money`.
- Produces:
  - `createRetainer(input): Promise<{ subscriptionId: string; checkoutUrl: string }>`
  - `openRetainerPeriod(input: { stripeSubscriptionId: string; periodStart: Date; periodEnd: Date; amountCents: number; invoiceRef: string }): Promise<string | null>`
  - `cancelRetainer(input: { subscriptionId: string; gateway: PaymentGatewayAdapter }): Promise<{ cancelEffectiveAt: Date | null }>`

- [ ] **Step 1: Extend the gateway interface**

In `src/lib/escrow/gateway.ts`, add to `PaymentGatewayAdapter`:

```ts
  /** Hosted subscription checkout for a monthly retainer. */
  createSubscriptionCheckout(req: {
    subscriptionRecordId: string
    monthlyAmountCents: number
    currency: string
    productName: string
    clientEmail: string
    successUrl: string
    cancelUrl: string
  }): Promise<{ checkoutUrl: string }>

  /** Stops future billing. Never cancels retroactively. */
  cancelSubscriptionAtPeriodEnd(stripeSubscriptionId: string): Promise<{ cancelAt: Date | null }>
```

Add matching methods to `FakeGateway` in the same file:

```ts
  subscriptionCancels: string[] = []

  async createSubscriptionCheckout(req: { subscriptionRecordId: string }) {
    return { checkoutUrl: `https://fake.test/subscribe/${req.subscriptionRecordId}` }
  }

  async cancelSubscriptionAtPeriodEnd(stripeSubscriptionId: string) {
    this.subscriptionCancels.push(stripeSubscriptionId)
    return { cancelAt: new Date('2026-10-01T00:00:00Z') }
  }
```

In `src/lib/escrow/stripe-gateway.ts`, add:

```ts
  async createSubscriptionCheckout(req) {
    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      customer_email: req.clientEmail,
      line_items: [
        {
          price_data: {
            currency: req.currency.toLowerCase(),
            product_data: { name: req.productName },
            unit_amount: req.monthlyAmountCents,
            recurring: { interval: 'month' },
          },
          quantity: 1,
        },
      ],
      metadata: { type: 'counseling_retainer', subscriptionRecordId: req.subscriptionRecordId },
      subscription_data: {
        metadata: { type: 'counseling_retainer', subscriptionRecordId: req.subscriptionRecordId },
      },
      success_url: req.successUrl,
      cancel_url: req.cancelUrl,
    })
    if (!session.url) throw new Error('Stripe returned a subscription session with no URL')
    return { checkoutUrl: session.url }
  },

  async cancelSubscriptionAtPeriodEnd(stripeSubscriptionId: string) {
    // cancel_at_period_end, never an immediate cancel: the client has paid for
    // the current period and keeps it.
    const updated = await stripe.subscriptions.update(stripeSubscriptionId, {
      cancel_at_period_end: true,
    })
    return { cancelAt: updated.cancel_at ? new Date(updated.cancel_at * 1000) : null }
  },
```

- [ ] **Step 2: Write the retainer ledger**

Create `src/lib/pricing/retainer-ledger.ts`:

```ts
import { PrismaClient } from '@prisma/client'
import { splitFee } from '@/lib/escrow/money'
import { activePlatformFeeBps } from '@/lib/escrow/ledger'
import type { PaymentGatewayAdapter } from '@/lib/escrow/gateway'
import { validateRetainerConsent, hashTerms } from '@/lib/pricing/rosca'

const prisma = new PrismaClient()

/**
 * Starts a monthly retainer.
 *
 * Refuses without valid consent evidence. A negative-option sale with no proof
 * of what the customer was shown is not defensible, so the subscription simply
 * cannot be created.
 */
export async function createRetainer(input: {
  subjectId: string
  counselorId: string
  serviceId: string
  monthlyPriceCents: number
  currency: string
  productName: string
  clientEmail: string
  termsText: string
  acknowledged: boolean
  ipAddress: string | null
  userAgent: string | null
  successUrl: string
  cancelUrl: string
  gateway: PaymentGatewayAdapter
}): Promise<{ subscriptionId: string; checkoutUrl: string }> {
  const consent = validateRetainerConsent({
    termsText: input.termsText,
    termsHash: hashTerms(input.termsText),
    acknowledged: input.acknowledged,
  })
  if (consent.status === 'REJECTED') {
    throw new Error(`Retainer consent invalid: ${consent.reason}`)
  }

  const counselor = await prisma.counselor.findUnique({
    where: { id: input.counselorId },
    select: { isApproved: true, payoutsEnabled: true },
  })
  if (!counselor) throw new Error(`Unknown counselor ${input.counselorId}`)
  if (!counselor.isApproved) throw new Error('Counselor is not approved')
  if (!counselor.payoutsEnabled) {
    throw new Error('Counselor has not completed payout onboarding')
  }

  const record = await prisma.retainerSubscription.create({
    data: {
      subjectId: input.subjectId,
      counselorId: input.counselorId,
      serviceId: input.serviceId,
      monthlyPriceCents: input.monthlyPriceCents,
      currency: input.currency,
      // Replaced by the webhook once Stripe creates the real subscription.
      stripeSubscriptionId: `pending_${crypto.randomUUID()}`,
      consentTermsText: input.termsText,
      consentTermsHash: hashTerms(input.termsText),
      consentedAt: new Date(),
      consentIpAddress: input.ipAddress,
      consentUserAgent: input.userAgent,
    },
    select: { id: true },
  })

  const { checkoutUrl } = await input.gateway.createSubscriptionCheckout({
    subscriptionRecordId: record.id,
    monthlyAmountCents: input.monthlyPriceCents,
    currency: input.currency,
    productName: input.productName,
    clientEmail: input.clientEmail,
    successUrl: input.successUrl,
    cancelUrl: input.cancelUrl,
  })

  return { subscriptionId: record.id, checkoutUrl }
}

/**
 * Opens one billing period's escrow.
 *
 * The completion timestamps are set to the period end deliberately: that makes
 * the existing shouldAutoRelease fire at period close, and canFileClaim true
 * for the whole month, so the client has the entire period to raise a concern
 * and the counselor is paid in arrears without anyone pressing a button.
 *
 * Returns null when a period escrow already exists, so a redelivered invoice
 * webhook charges nobody twice.
 */
export async function openRetainerPeriod(input: {
  stripeSubscriptionId: string
  periodStart: Date
  periodEnd: Date
  amountCents: number
  invoiceRef: string
}): Promise<string | null> {
  const sub = await prisma.retainerSubscription.findUnique({
    where: { stripeSubscriptionId: input.stripeSubscriptionId },
    select: { id: true, subjectId: true, counselorId: true, serviceId: true, currency: true },
  })
  if (!sub) return null

  const existing = await prisma.escrowTransaction.findFirst({
    where: { retainerSubscriptionId: sub.id, retainerPeriodStart: input.periodStart },
    select: { id: true },
  })
  if (existing) return null

  const feeBps = await activePlatformFeeBps(sub.counselorId)
  const { platformTakeCents, counselorPayoutCents } = splitFee(input.amountCents, feeBps)

  const escrow = await prisma.escrowTransaction.create({
    data: {
      subjectId: sub.subjectId,
      counselorId: sub.counselorId,
      serviceId: sub.serviceId,
      sourceCurrency: sub.currency,
      targetCurrency: sub.currency,
      grossAmountSourceCents: input.amountCents,
      grossAmountTargetCents: input.amountCents,
      platformFeeBps: feeBps,
      platformTakeCents,
      counselorPayoutCents,
      gatewayPaymentRef: input.invoiceRef,
      gatewaySourceRef: input.invoiceRef,
      retainerSubscriptionId: sub.id,
      retainerPeriodStart: input.periodStart,
      retainerPeriodEnd: input.periodEnd,
      status: 'HELD',
      // The two lines that let the existing rules do all the work.
      counselorCompletedAt: input.periodEnd,
      autoReleaseAt: input.periodEnd,
    },
    select: { id: true },
  })

  await prisma.retainerSubscription.update({
    where: { id: sub.id },
    data: { currentPeriodStart: input.periodStart, currentPeriodEnd: input.periodEnd },
  })

  return escrow.id
}

/**
 * Stops future billing.
 *
 * One call, no retention flow, no confirmation chain -- ROSCA requires
 * cancellation to be at least as easy as signing up. Effective at the end of
 * the period already paid for, so the client keeps the time they bought.
 */
export async function cancelRetainer(input: {
  subscriptionId: string
  gateway: PaymentGatewayAdapter
}): Promise<{ cancelEffectiveAt: Date | null }> {
  const sub = await prisma.retainerSubscription.findUnique({
    where: { id: input.subscriptionId },
    select: { id: true, stripeSubscriptionId: true, currentPeriodEnd: true, status: true },
  })
  if (!sub) throw new Error(`Unknown retainer ${input.subscriptionId}`)
  if (sub.status === 'CANCELED') return { cancelEffectiveAt: sub.currentPeriodEnd }

  const { cancelAt } = await input.gateway.cancelSubscriptionAtPeriodEnd(sub.stripeSubscriptionId)
  const effective = cancelAt ?? sub.currentPeriodEnd

  await prisma.retainerSubscription.update({
    where: { id: sub.id },
    data: { status: 'CANCELED', canceledAt: new Date(), cancelEffectiveAt: effective },
  })

  return { cancelEffectiveAt: effective }
}
```

Add `import crypto from 'crypto'` at the top if the compiler asks for it.

- [ ] **Step 3: Handle the retainer webhooks**

In `src/app/api/webhooks/stripe/route.ts`, add the import:

```ts
import { openRetainerPeriod } from '@/lib/pricing/retainer-ledger'
```

Inside `case 'checkout.session.completed':`, add a branch that records the real Stripe subscription id:

```ts
      if (
        session.metadata?.type === 'counseling_retainer' &&
        session.metadata.subscriptionRecordId &&
        typeof session.subscription === 'string'
      ) {
        await prisma.retainerSubscription.updateMany({
          where: { id: session.metadata.subscriptionRecordId },
          data: { stripeSubscriptionId: session.subscription },
        })
      }
```

Replace the existing `case 'invoice.payment_succeeded':` body with:

```ts
    case 'invoice.payment_succeeded': {
      const invoice = event.data.object as Stripe.Invoice
      const subscriptionId =
        typeof invoice.subscription === 'string' ? invoice.subscription : invoice.subscription?.id
      const line = invoice.lines?.data?.[0]

      if (subscriptionId && line?.period?.start && line?.period?.end) {
        // Idempotent: openRetainerPeriod returns null without writing when a
        // period escrow already exists.
        await openRetainerPeriod({
          stripeSubscriptionId: subscriptionId,
          periodStart: new Date(line.period.start * 1000),
          periodEnd: new Date(line.period.end * 1000),
          amountCents: invoice.amount_paid,
          invoiceRef: invoice.id,
        })
      }
      break
    }
```

Add a past-due branch alongside the other cases:

```ts
    case 'invoice.payment_failed': {
      const invoice = event.data.object as Stripe.Invoice
      const subscriptionId =
        typeof invoice.subscription === 'string' ? invoice.subscription : invoice.subscription?.id
      if (subscriptionId) {
        // No escrow is opened for an unpaid period, so nothing is held that
        // was never collected.
        await prisma.retainerSubscription.updateMany({
          where: { stripeSubscriptionId: subscriptionId },
          data: { status: 'PAST_DUE' },
        })
      }
      break
    }
```

- [ ] **Step 4: Verify**

```bash
npx tsc --noEmit
npm test
```

Expected: no type errors, all tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/lib/pricing/retainer-ledger.ts src/lib/escrow/gateway.ts src/lib/escrow/stripe-gateway.ts src/app/api/webhooks/stripe/route.ts
git commit -m "Add retainer subscriptions with per-period escrow"
```

---

### Task 6: Client routes

**Files:**
- Create: `src/app/api/counseling/packages/route.ts`
- Create: `src/app/api/counseling/packages/[purchaseId]/refund-unused/route.ts`
- Create: `src/app/api/counseling/retainers/route.ts`
- Create: `src/app/api/counseling/retainers/[subscriptionId]/cancel/route.ts`

**Interfaces:**
- Consumes: everything from `package-ledger.ts` and `retainer-ledger.ts`; `buildRetainerTerms` from `@/lib/pricing/rosca`; `stripeGateway`.
- Produces: four routes.

- [ ] **Step 1: Package purchase route**

Create `src/app/api/counseling/packages/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { createPackagePurchase } from '@/lib/pricing/package-ledger'
import { stripeGateway } from '@/lib/escrow/stripe-gateway'

const bodySchema = z.object({
  counselorId: z.string().uuid(),
  serviceId: z.string(),
})

export async function POST(req: Request) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { subjectId: true },
  })
  if (!user?.subjectId) {
    return NextResponse.json({ error: 'Account is not provisioned' }, { status: 409 })
  }

  const service = await prisma.coachService.findUnique({
    where: { id: parsed.data.serviceId },
    select: {
      id: true,
      title: true,
      priceCents: true,
      currency: true,
      pricingModel: true,
      packageSessionCount: true,
    },
  })
  if (!service) return NextResponse.json({ error: 'Unknown service' }, { status: 404 })
  if (service.pricingModel !== 'PACKAGE' || !service.packageSessionCount) {
    return NextResponse.json({ error: 'This service is not sold as a package.' }, { status: 400 })
  }

  const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'

  try {
    const { purchaseId, checkoutUrl } = await createPackagePurchase({
      subjectId: user.subjectId,
      counselorId: parsed.data.counselorId,
      serviceId: service.id,
      sessionCount: service.packageSessionCount,
      totalCents: service.priceCents,
      currency: service.currency,
      productName: `${service.title} (${service.packageSessionCount} sessions)`,
      clientEmail: session.user.email,
      successUrl: `${baseUrl}/counseling/booking/success?session={CHECKOUT_SESSION_ID}`,
      cancelUrl: `${baseUrl}/coach`,
      gateway: stripeGateway,
    })
    return NextResponse.json({ purchaseId, checkoutUrl }, { status: 201 })
  } catch (err) {
    console.error('[package] purchase failed', err)
    return NextResponse.json({ error: 'Could not start this purchase.' }, { status: 500 })
  }
}
```

- [ ] **Step 2: Unused-session refund route**

Create `src/app/api/counseling/packages/[purchaseId]/refund-unused/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { refundUnusedSessions } from '@/lib/pricing/package-ledger'
import { stripeGateway } from '@/lib/escrow/stripe-gateway'

/**
 * Refunds the sessions a client has not used.
 *
 * Available to the purchasing client themselves, at any time, with no expiry:
 * money held for counseling that never happened is not ours to keep.
 */
export async function POST(req: Request, { params }: { params: Promise<{ purchaseId: string }> }) {
  const { purchaseId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const purchase = await prisma.packagePurchase.findUnique({
    where: { id: purchaseId },
    select: { id: true, subjectId: true },
  })
  if (!purchase) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { subjectId: true },
  })
  if (!user?.subjectId || user.subjectId !== purchase.subjectId) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  try {
    const result = await refundUnusedSessions({ purchaseId, gateway: stripeGateway })
    if (result.refundedSessions === 0) {
      return NextResponse.json(
        { error: 'There are no unused sessions left on this package.' },
        { status: 409 }
      )
    }
    return NextResponse.json(result)
  } catch (err) {
    console.error('[package] refund failed', err)
    return NextResponse.json({ error: 'Could not process this refund.' }, { status: 500 })
  }
}
```

- [ ] **Step 3: Retainer subscribe route**

Create `src/app/api/counseling/retainers/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { createRetainer } from '@/lib/pricing/retainer-ledger'
import { buildRetainerTerms } from '@/lib/pricing/rosca'
import { stripeGateway } from '@/lib/escrow/stripe-gateway'

const bodySchema = z.object({
  counselorId: z.string().uuid(),
  serviceId: z.string(),
  /**
   * The client's separate, affirmative agreement to automatic renewal.
   * Deliberately its own field: ROSCA requires consent to the negative-option
   * feature specifically, not bundled into a general terms acceptance.
   */
  acknowledgedAutoRenewal: z.literal(true),
})

export async function POST(req: Request) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Please confirm you understand this renews automatically each month.' },
      { status: 400 }
    )
  }

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { subjectId: true },
  })
  if (!user?.subjectId) {
    return NextResponse.json({ error: 'Account is not provisioned' }, { status: 409 })
  }

  const service = await prisma.coachService.findUnique({
    where: { id: parsed.data.serviceId },
    select: { id: true, title: true, priceCents: true, currency: true, pricingModel: true },
  })
  if (!service) return NextResponse.json({ error: 'Unknown service' }, { status: 404 })
  if (service.pricingModel !== 'RETAINER') {
    return NextResponse.json({ error: 'This service is not a monthly retainer.' }, { status: 400 })
  }

  const counselor = await prisma.counselor.findUnique({
    where: { id: parsed.data.counselorId },
    select: { firstName: true, lastName: true },
  })
  if (!counselor) return NextResponse.json({ error: 'Unknown counselor' }, { status: 404 })

  // The terms are rebuilt server-side from the same inputs the client was
  // shown, so a tampered client cannot store a weaker disclosure as evidence.
  const termsText = buildRetainerTerms({
    counselorName: `${counselor.firstName} ${counselor.lastName}`,
    monthlyPriceCents: service.priceCents,
    currency: service.currency,
  })

  const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'

  try {
    const { subscriptionId, checkoutUrl } = await createRetainer({
      subjectId: user.subjectId,
      counselorId: parsed.data.counselorId,
      serviceId: service.id,
      monthlyPriceCents: service.priceCents,
      currency: service.currency,
      productName: service.title,
      clientEmail: session.user.email,
      termsText,
      acknowledged: parsed.data.acknowledgedAutoRenewal,
      ipAddress: req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null,
      userAgent: req.headers.get('user-agent')?.slice(0, 300) ?? null,
      successUrl: `${baseUrl}/counseling/retainer/success`,
      cancelUrl: `${baseUrl}/coach`,
      gateway: stripeGateway,
    })
    return NextResponse.json({ subscriptionId, checkoutUrl }, { status: 201 })
  } catch (err) {
    console.error('[retainer] subscribe failed', err)
    return NextResponse.json({ error: 'Could not start this arrangement.' }, { status: 500 })
  }
}
```

- [ ] **Step 4: Cancel route**

Create `src/app/api/counseling/retainers/[subscriptionId]/cancel/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { cancelRetainer } from '@/lib/pricing/retainer-ledger'
import { stripeGateway } from '@/lib/escrow/stripe-gateway'

/**
 * Click-to-cancel.
 *
 * ROSCA requires cancellation to be at least as simple as signing up. This is
 * one POST with no body, no retention offer, no confirmation chain and no
 * reason field. Do not add one.
 */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ subscriptionId: string }> }
) {
  const { subscriptionId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const sub = await prisma.retainerSubscription.findUnique({
    where: { id: subscriptionId },
    select: { id: true, subjectId: true },
  })
  if (!sub) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { subjectId: true },
  })
  if (!user?.subjectId || user.subjectId !== sub.subjectId) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  try {
    const { cancelEffectiveAt } = await cancelRetainer({
      subscriptionId,
      gateway: stripeGateway,
    })
    return NextResponse.json({ ok: true, cancelEffectiveAt })
  } catch (err) {
    console.error('[retainer] cancel failed', err)
    return NextResponse.json({ error: 'Could not cancel this arrangement.' }, { status: 500 })
  }
}
```

- [ ] **Step 5: Verify**

```bash
npx tsc --noEmit
npm test
```

Then, with the dev server running on port 3000 (never start a second one):

```bash
for p in \
  "counseling/packages" \
  "counseling/packages/00000000-0000-0000-0000-000000000000/refund-unused" \
  "counseling/retainers" \
  "counseling/retainers/00000000-0000-0000-0000-000000000000/cancel"; do
  printf '%-70s %s\n' "$p" "$(curl -s -o /dev/null -w '%{http_code}' --max-time 60 -X POST "http://localhost:3000/api/$p" -H 'Content-Type: application/json' -d '{}')"
done
```

Expected: `401` for all four.

- [ ] **Step 6: Commit**

```bash
git add src/app/api/counseling/packages src/app/api/counseling/retainers
git commit -m "Add package and retainer client routes"
```

---

### Task 7: Counselor configuration and the ROSCA disclosure screen

Two gaps self-review found. C2a's pricing route only accepts `FIXED`, `SLIDING_SCALE` and `INTRO`, so a counselor cannot create a package or retainer at all. And ROSCA's central obligation — material terms disclosed **before** billing information is collected — is a property of the screen, which no task builds.

**Files:**
- Modify: `src/app/api/counselor/services/[serviceId]/pricing/route.ts`
- Create: `src/app/api/counseling/retainers/terms/route.ts`
- Create: `src/components/counseling/RetainerDisclosure.tsx`

**Interfaces:**
- Consumes: `buildRetainerTerms` from `@/lib/pricing/rosca`.
- Produces: `GET /api/counseling/retainers/terms?serviceId=…&counselorId=…` returning `{ termsText: string }`; the `RetainerDisclosure` component.

- [ ] **Step 1: Accept the new pricing models**

In `src/app/api/counselor/services/[serviceId]/pricing/route.ts`, replace the schema with:

```ts
const bodySchema = z
  .object({
    pricingModel: z.enum(['FIXED', 'SLIDING_SCALE', 'INTRO', 'PACKAGE', 'RETAINER']),
    priceCents: z.number().int().min(0).max(100_000_00),
    minPriceCents: z.number().int().min(0).nullable().optional(),
    maxPriceCents: z.number().int().min(0).nullable().optional(),
    introPerClientLimit: z.number().int().min(1).max(5).optional(),
    /** Required for PACKAGE. priceCents is the total for all sessions. */
    packageSessionCount: z.number().int().min(2).max(52).nullable().optional(),
  })
  .refine(
    (v) =>
      v.pricingModel !== 'SLIDING_SCALE' ||
      (typeof v.minPriceCents === 'number' &&
        typeof v.maxPriceCents === 'number' &&
        v.minPriceCents <= v.maxPriceCents),
    { message: 'A sliding scale needs a minimum and a maximum, with the minimum lower.' }
  )
  .refine((v) => v.pricingModel !== 'PACKAGE' || typeof v.packageSessionCount === 'number', {
    message: 'A package needs to say how many sessions it contains.',
  })
  .refine((v) => v.pricingModel !== 'RETAINER' || v.priceCents > 0, {
    message: 'A monthly retainer needs a price.',
  })
```

and in the `update` call add, beside the other cleared fields:

```ts
      // Cleared when the model is not a package, so a stale session count
      // cannot resurface if the counselor switches back later.
      packageSessionCount:
        parsed.data.pricingModel === 'PACKAGE' ? (parsed.data.packageSessionCount ?? null) : null,
```

- [ ] **Step 2: Serve the disclosure text**

Create `src/app/api/counseling/retainers/terms/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { buildRetainerTerms } from '@/lib/pricing/rosca'

/**
 * The disclosure a client must read before the payment field appears.
 *
 * Served from the same builder the subscribe route uses to write the stored
 * evidence, so what the client is shown and what is recorded cannot drift.
 */
export async function GET(req: Request) {
  const url = new URL(req.url)
  const serviceId = url.searchParams.get('serviceId')
  const counselorId = url.searchParams.get('counselorId')
  if (!serviceId || !counselorId) {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  }

  const service = await prisma.coachService.findUnique({
    where: { id: serviceId },
    select: { priceCents: true, currency: true, pricingModel: true },
  })
  const counselor = await prisma.counselor.findUnique({
    where: { id: counselorId },
    select: { firstName: true, lastName: true },
  })
  if (!service || !counselor) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (service.pricingModel !== 'RETAINER') {
    return NextResponse.json({ error: 'This service is not a monthly retainer.' }, { status: 400 })
  }

  return NextResponse.json({
    termsText: buildRetainerTerms({
      counselorName: `${counselor.firstName} ${counselor.lastName}`,
      monthlyPriceCents: service.priceCents,
      currency: service.currency,
    }),
  })
}
```

- [ ] **Step 3: Build the disclosure screen**

Create `src/components/counseling/RetainerDisclosure.tsx`:

```tsx
'use client'

import { useEffect, useState } from 'react'

/**
 * ROSCA disclosure for a monthly retainer.
 *
 * The order on screen is the compliance requirement, not a style choice: the
 * material terms appear ABOVE the control that starts payment, the consent
 * checkbox speaks only about automatic renewal, and the subscribe button stays
 * disabled until it is ticked. Do not bundle this checkbox with terms of
 * service acceptance, and do not move it below the button.
 */
export function RetainerDisclosure({
  counselorId,
  serviceId,
  counselorName,
}: {
  counselorId: string
  serviceId: string
  counselorName: string
}) {
  const [terms, setTerms] = useState<string | null>(null)
  const [acknowledged, setAcknowledged] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    fetch(`/api/counseling/retainers/terms?serviceId=${serviceId}&counselorId=${counselorId}`)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('Could not load terms'))))
      .then((data) => setTerms(data.termsText))
      .catch(() => setError('We could not load the terms. Please refresh and try again.'))
  }, [serviceId, counselorId])

  async function subscribe() {
    setSubmitting(true)
    setError(null)
    try {
      const res = await fetch('/api/counseling/retainers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ counselorId, serviceId, acknowledgedAutoRenewal: true }),
      })
      const payload = await res.json()
      if (!res.ok) throw new Error(payload.error ?? 'Could not start this arrangement.')
      window.location.href = payload.checkoutUrl
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong')
      setSubmitting(false)
    }
  }

  return (
    <div className="mx-auto max-w-xl px-4 py-8">
      <h1 className="font-serif text-2xl text-slate-900">
        Monthly support with {counselorName}
      </h1>

      {/* Terms first, above everything that leads to payment. */}
      <div className="mt-6 rounded-lg border border-slate-200 bg-slate-50 p-5">
        {terms ? (
          <p className="whitespace-pre-line text-sm leading-relaxed text-slate-800">{terms}</p>
        ) : (
          <p className="text-sm text-slate-500">Loading the terms&hellip;</p>
        )}
      </div>

      <label className="mt-5 flex items-start gap-3 text-sm text-slate-800">
        <input
          type="checkbox"
          checked={acknowledged}
          onChange={(e) => setAcknowledged(e.target.checked)}
          disabled={!terms}
          className="mt-1 h-4 w-4"
        />
        <span>
          I understand this renews automatically every month until I cancel, and that I can
          cancel at any time from my account.
        </span>
      </label>

      {error && (
        <p role="alert" className="mt-4 text-sm text-red-600">
          {error}
        </p>
      )}

      <button
        type="button"
        onClick={subscribe}
        disabled={!terms || !acknowledged || submitting}
        className="mt-6 w-full rounded-lg bg-rose-700 px-4 py-3 font-medium text-white transition-colors hover:bg-rose-800 disabled:cursor-not-allowed disabled:opacity-40"
      >
        {submitting ? 'Starting…' : 'Continue to payment'}
      </button>

      <p className="mt-3 text-center text-xs text-slate-500">
        You can cancel in one step from your account at any time.
      </p>
    </div>
  )
}
```

- [ ] **Step 4: Verify**

```bash
npx tsc --noEmit
npm test
```

Then, with the dev server running:

```bash
curl -s -o /dev/null -w '%{http_code}\n' "http://localhost:3000/api/counseling/retainers/terms?serviceId=x&counselorId=y"
```

Expected: `404` — the route is public by design (the disclosure must be readable before anyone commits to anything), and returns not-found for an unknown service rather than leaking whether either id exists.

Confirm the subscribe route still rejects a request that omits the acknowledgement:

```bash
curl -s -X POST http://localhost:3000/api/counseling/retainers \
  -H 'Content-Type: application/json' \
  -d '{"counselorId":"00000000-0000-0000-0000-000000000000","serviceId":"x"}' | head -c 200
```

Expected: `401` unauthenticated. Signed in, it would be a 400 naming the missing acknowledgement.

- [ ] **Step 5: Commit**

```bash
git add src/app/api/counselor/services src/app/api/counseling/retainers/terms src/components/counseling/RetainerDisclosure.tsx
git commit -m "Let counselors configure packages and retainers, add the ROSCA disclosure screen"
```

---

## Verification checklist

- [ ] `npm test` — all suites pass, including the state-machine boundary guard
- [ ] `npx tsc --noEmit` — no type errors
- [ ] `npm run db:check` — migration history rebuilds the schema exactly
- [ ] **`EscrowStatus` still has exactly seven values and the legal edge set is unchanged**
- [ ] Package split parts always sum to the total, across the exhaustive loop
- [ ] All four new routes return 401 unauthenticated
- [ ] The retainer route rejects a request without `acknowledgedAutoRenewal: true`
- [ ] Cancellation is one POST with no body and no retention step
- [ ] The disclosure names the price, the monthly frequency, that renewal is automatic, how to cancel and when it takes effect
- [ ] The disclosure renders ABOVE the subscribe control, and the control is disabled until the checkbox is ticked
- [ ] A counselor can set a service to PACKAGE with a session count, and to RETAINER

**Not verified, and say so:** every Stripe call, including subscription creation and cancellation. This repo has no Stripe credentials. Before launch, run a test-mode package purchase confirming N escrow rows appear, and a test-mode retainer through two billing cycles confirming one escrow per period and that cancellation stops the third.
