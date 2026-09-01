# Escrow & Dispute Resolution Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the counselor marketplace take money, hold it until the service is delivered, and resolve disputes through AI triage finalised by a human — without the platform ever taking custody of funds.

**Architecture:** Money arithmetic and the escrow state machine are pure, database-free modules that Jest exercises directly. Stripe sits behind a thin adapter interface so every rule is testable without network or credentials. Held funds live in the platform's Stripe balance and move by Transfer on release; MyVow never holds them.

**Tech Stack:** Next.js 15 (App Router), Prisma 5 + PostgreSQL, TypeScript 5, Jest 29, Zod 3, Stripe Node SDK 14 (already a dependency).

**Spec:** `docs/superpowers/specs/2026-08-31-escrow-and-dispute-resolution-design.md`

## Global Constraints

- **Money is integer minor units.** Never `Decimal`, never floats. Follows `Counselor.hourlyRateCents`.
- **Escrow keys on `subjectId`, never `userId`.** The single exception is `DisputeClaim.resolvedByUserId` — accountability for a money decision names a person.
- **Never write to the `Wallet` model.** A counselor balance accruing there is MyVow holding other people's money, which triggers state money-transmitter licensing.
- **Never mark released without a transfer id.** A release with no `gatewayTransferRef` is a lie in the ledger.
- **Every status change writes an `EscrowAuditTrail` row.** Append-only, trigger-enforced.
- **The dispute AI never receives counseling content.** Service description, scope agreement, claim, counselor reply, timing metadata, dispute history. Nothing else.
- **The dispute AI never proposes a refund figure.**
- **Platform fee default: `1700` bps (17%).** Frozen onto each escrow row at creation.
- **`QUALITY_SHORTFALL` refunds are 1–7000 bps. `SCOPE_FAILURE` and `MISREPRESENTATION` may reach 10000 bps.**
- **Client statements, counselor replies and resolution notes are encrypted** via `encryptToBytes` from `@/lib/encryption`.
- **No Stripe credentials exist in this repo.** Everything except live Stripe calls must be verifiable without them. State that plainly rather than claiming verification you did not do.
- Follow existing conventions: `@/` alias, `@@map()` snake_case, `@db.Timestamptz(6)`, `@db.Uuid` for new keys, `///` doc comments explaining *why*.
- Schema changes follow `docs/schema-changes.md`. `npm run db:check` must pass after every migration.
- Commit after every task. `npm test` before each commit.

---

# Phase 1 — Escrow core

### Task 1: Money arithmetic

The pure core. Every money bug that matters lives here, and none of it needs a database.

**Files:**
- Create: `src/lib/escrow/money.ts`
- Test: `__tests__/escrow-money.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `DEFAULT_PLATFORM_FEE_BPS: 1700`
  - `splitFee(netCents: number, feeBps: number): { platformTakeCents: number; counselorPayoutCents: number }`
  - `splitRefund(input: { grossCents: number; platformTakeCents: number; counselorPayoutCents: number; refundBps: number }): { clientRefundCents: number; platformGivebackCents: number; counselorGivebackCents: number }`

- [ ] **Step 1: Write the failing test**

Create `__tests__/escrow-money.test.ts`:

```ts
import { splitFee, splitRefund, DEFAULT_PLATFORM_FEE_BPS } from '@/lib/escrow/money'

describe('splitFee', () => {
  it('splits a round amount at the default rate', () => {
    expect(splitFee(20000, DEFAULT_PLATFORM_FEE_BPS)).toEqual({
      platformTakeCents: 3400,
      counselorPayoutCents: 16600,
    })
  })

  it('never loses or invents a cent', () => {
    for (let net = 0; net <= 2000; net++) {
      for (const bps of [0, 1, 999, 1700, 3333, 10000]) {
        const { platformTakeCents, counselorPayoutCents } = splitFee(net, bps)
        expect(platformTakeCents + counselorPayoutCents).toBe(net)
        expect(platformTakeCents).toBeGreaterThanOrEqual(0)
        expect(counselorPayoutCents).toBeGreaterThanOrEqual(0)
      }
    }
  })

  it('gives the counselor the rounding remainder', () => {
    // 1 cent at 17% is 0.17c: the platform floors to 0, counselor keeps it.
    expect(splitFee(1, 1700)).toEqual({ platformTakeCents: 0, counselorPayoutCents: 1 })
  })

  it('handles a zero-value booking', () => {
    expect(splitFee(0, 1700)).toEqual({ platformTakeCents: 0, counselorPayoutCents: 0 })
  })

  it('handles a 100% fee', () => {
    expect(splitFee(5000, 10000)).toEqual({ platformTakeCents: 5000, counselorPayoutCents: 0 })
  })

  it('rejects a nonsensical rate', () => {
    expect(() => splitFee(100, -1)).toThrow()
    expect(() => splitFee(100, 10001)).toThrow()
  })

  it('rejects non-integer money', () => {
    expect(() => splitFee(100.5, 1700)).toThrow()
  })
})

describe('splitRefund', () => {
  const booking = { grossCents: 20000, platformTakeCents: 3400, counselorPayoutCents: 16600 }

  it('splits a 50% refund proportionally', () => {
    expect(splitRefund({ ...booking, refundBps: 5000 })).toEqual({
      clientRefundCents: 10000,
      platformGivebackCents: 1700,
      counselorGivebackCents: 8300,
    })
  })

  it('a full refund returns everything and leaves nobody holding anything', () => {
    expect(splitRefund({ ...booking, refundBps: 10000 })).toEqual({
      clientRefundCents: 20000,
      platformGivebackCents: 3400,
      counselorGivebackCents: 16600,
    })
  })

  it('the givebacks always sum to the client refund', () => {
    for (const refundBps of [1, 250, 3333, 5000, 6999, 7000, 10000]) {
      const r = splitRefund({ ...booking, refundBps })
      expect(r.platformGivebackCents + r.counselorGivebackCents).toBe(r.clientRefundCents)
    }
  })

  it('never gives back more than was taken', () => {
    for (let refundBps = 0; refundBps <= 10000; refundBps += 7) {
      const r = splitRefund({ ...booking, refundBps })
      expect(r.platformGivebackCents).toBeLessThanOrEqual(booking.platformTakeCents)
      expect(r.counselorGivebackCents).toBeLessThanOrEqual(booking.counselorPayoutCents)
    }
  })

  it('rejects a refund rate outside 0..10000', () => {
    expect(() => splitRefund({ ...booking, refundBps: 10001 })).toThrow()
  })
})
```

- [ ] **Step 2: Run the test and verify it fails**

Run: `npx jest __tests__/escrow-money.test.ts`
Expected: FAIL — `Cannot find module '@/lib/escrow/money'`

- [ ] **Step 3: Write the implementation**

Create `src/lib/escrow/money.ts`:

```ts
/**
 * Escrow money arithmetic.
 *
 * Pure: no database, no environment, no network. Every money bug that matters
 * on this platform is in this file, so it is exhaustively testable in
 * isolation.
 *
 * All amounts are integer minor units -- cents, kobo, or the local equivalent.
 * Never Decimal, never floats. `Counselor.hourlyRateCents` set this convention;
 * decimal money plus foreign exchange invites rounding drift, and a financial
 * ledger is the wrong place to discover it.
 */

/** Platform's default cut, in basis points. 1700 = 17%. */
export const DEFAULT_PLATFORM_FEE_BPS = 1700

const BPS_DENOMINATOR = 10_000

function assertMinorUnits(value: number, label: string): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${label} must be a non-negative integer of minor units, got ${value}`)
  }
}

function assertBps(value: number, label: string): void {
  if (!Number.isInteger(value) || value < 0 || value > BPS_DENOMINATOR) {
    throw new Error(`${label} must be an integer between 0 and ${BPS_DENOMINATOR}, got ${value}`)
  }
}

/**
 * Splits a booking between the platform and the counselor.
 *
 * The platform's share is floored and the counselor takes the remainder, so
 * the two always sum back to the input exactly. Cents can neither vanish nor
 * be invented, whatever the rate.
 */
export function splitFee(
  netCents: number,
  feeBps: number
): { platformTakeCents: number; counselorPayoutCents: number } {
  assertMinorUnits(netCents, 'netCents')
  assertBps(feeBps, 'feeBps')

  const platformTakeCents = Math.floor((netCents * feeBps) / BPS_DENOMINATOR)
  return { platformTakeCents, counselorPayoutCents: netCents - platformTakeCents }
}

/**
 * Splits an upheld refund proportionally.
 *
 * The platform refunds its fee share and the counselor refunds theirs, so the
 * platform never keeps a full fee on a service it has just adjudicated as
 * deficient.
 *
 * The client's total is authoritative and computed from gross; the counselor
 * absorbs the rounding, so the two givebacks always sum to exactly what the
 * client receives.
 */
export function splitRefund(input: {
  grossCents: number
  platformTakeCents: number
  counselorPayoutCents: number
  refundBps: number
}): { clientRefundCents: number; platformGivebackCents: number; counselorGivebackCents: number } {
  const { grossCents, platformTakeCents, counselorPayoutCents, refundBps } = input
  assertMinorUnits(grossCents, 'grossCents')
  assertMinorUnits(platformTakeCents, 'platformTakeCents')
  assertMinorUnits(counselorPayoutCents, 'counselorPayoutCents')
  assertBps(refundBps, 'refundBps')

  if (platformTakeCents + counselorPayoutCents !== grossCents) {
    throw new Error('platformTakeCents + counselorPayoutCents must equal grossCents')
  }

  const clientRefundCents = Math.floor((grossCents * refundBps) / BPS_DENOMINATOR)
  const platformGivebackCents = Math.floor((platformTakeCents * refundBps) / BPS_DENOMINATOR)
  const counselorGivebackCents = clientRefundCents - platformGivebackCents

  return { clientRefundCents, platformGivebackCents, counselorGivebackCents }
}
```

- [ ] **Step 4: Run the test and verify it passes**

Run: `npx jest __tests__/escrow-money.test.ts`
Expected: PASS — all suites green.

- [ ] **Step 5: Commit**

```bash
git add src/lib/escrow/money.ts __tests__/escrow-money.test.ts
git commit -m "Add escrow money arithmetic"
```

---

### Task 2: Escrow state machine

**Files:**
- Create: `src/lib/escrow/state.ts`
- Test: `__tests__/escrow-state.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `type EscrowStatusName = 'PENDING_PAYMENT' | 'HELD' | 'DISPUTED' | 'RELEASED' | 'PARTIALLY_REFUNDED' | 'REFUNDED' | 'CHARGED_BACK'`
  - `type EscrowAction` — the trigger union
  - `assertTransition(from: EscrowStatusName, to: EscrowStatusName): void` — throws on an illegal edge
  - `canTransition(from: EscrowStatusName, to: EscrowStatusName): boolean`
  - `shouldAutoRelease(escrow: ReleaseCandidate, now: Date): boolean`
  - `interface ReleaseCandidate { status: EscrowStatusName; counselorCompletedAt: Date | null; clientCompletedAt: Date | null; autoReleaseAt: Date | null }`

- [ ] **Step 1: Write the failing test**

Create `__tests__/escrow-state.test.ts`:

```ts
import {
  assertTransition,
  canTransition,
  shouldAutoRelease,
  type EscrowStatusName,
  type ReleaseCandidate,
} from '@/lib/escrow/state'

const ALL: EscrowStatusName[] = [
  'PENDING_PAYMENT',
  'HELD',
  'DISPUTED',
  'RELEASED',
  'PARTIALLY_REFUNDED',
  'REFUNDED',
  'CHARGED_BACK',
]

const LEGAL: [EscrowStatusName, EscrowStatusName][] = [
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

describe('transitions', () => {
  it.each(LEGAL)('permits %s -> %s', (from, to) => {
    expect(canTransition(from, to)).toBe(true)
    expect(() => assertTransition(from, to)).not.toThrow()
  })

  // Table-driven on purpose: adding a status without deciding its edges makes
  // this fail, which is the point.
  it('rejects every edge not on the legal list', () => {
    for (const from of ALL) {
      for (const to of ALL) {
        const legal = LEGAL.some(([f, t]) => f === from && t === to)
        if (legal) continue
        expect(canTransition(from, to)).toBe(false)
        expect(() => assertTransition(from, to)).toThrow()
      }
    }
  })

  it('refuses to refund a released escrow', () => {
    expect(canTransition('RELEASED', 'REFUNDED')).toBe(false)
  })

  it('refuses to dispute a released escrow', () => {
    expect(canTransition('RELEASED', 'DISPUTED')).toBe(false)
  })
})

describe('shouldAutoRelease', () => {
  const now = new Date('2026-09-01T12:00:00Z')
  const past = new Date('2026-09-01T11:00:00Z')
  const future = new Date('2026-09-01T13:00:00Z')

  const base: ReleaseCandidate = {
    status: 'HELD',
    counselorCompletedAt: null,
    clientCompletedAt: null,
    autoReleaseAt: null,
  }

  it('releases when both parties have completed', () => {
    expect(
      shouldAutoRelease(
        { ...base, counselorCompletedAt: past, clientCompletedAt: past, autoReleaseAt: future },
        now
      )
    ).toBe(true)
  })

  it('releases when the counselor completed and the window has elapsed', () => {
    expect(
      shouldAutoRelease({ ...base, counselorCompletedAt: past, autoReleaseAt: past }, now)
    ).toBe(true)
  })

  it('does NOT release on the client alone', () => {
    expect(shouldAutoRelease({ ...base, clientCompletedAt: past }, now)).toBe(false)
  })

  it('does NOT release before the window elapses', () => {
    expect(
      shouldAutoRelease({ ...base, counselorCompletedAt: past, autoReleaseAt: future }, now)
    ).toBe(false)
  })

  // A claim filed at hour 71 must not be overtaken by the window.
  it('does NOT release while disputed, even past the window', () => {
    expect(
      shouldAutoRelease(
        {
          status: 'DISPUTED',
          counselorCompletedAt: past,
          clientCompletedAt: past,
          autoReleaseAt: past,
        },
        now
      )
    ).toBe(false)
  })

  it('does NOT release an escrow that is not held', () => {
    for (const status of ['PENDING_PAYMENT', 'RELEASED', 'REFUNDED'] as EscrowStatusName[]) {
      expect(
        shouldAutoRelease(
          { status, counselorCompletedAt: past, clientCompletedAt: past, autoReleaseAt: past },
          now
        )
      ).toBe(false)
    }
  })
})
```

- [ ] **Step 2: Run the test and verify it fails**

Run: `npx jest __tests__/escrow-state.test.ts`
Expected: FAIL — `Cannot find module '@/lib/escrow/state'`

- [ ] **Step 3: Write the implementation**

Create `src/lib/escrow/state.ts`:

```ts
/**
 * The escrow state machine.
 *
 * One table is the only place a transition is permitted, so no route can
 * invent an edge. Pure and database-free, so every rule -- including every
 * illegal transition -- is exercised directly by tests.
 */

export type EscrowStatusName =
  | 'PENDING_PAYMENT'
  | 'HELD'
  | 'DISPUTED'
  | 'RELEASED'
  | 'PARTIALLY_REFUNDED'
  | 'REFUNDED'
  | 'CHARGED_BACK'

export type EscrowAction =
  | 'CHECKOUT_CREATED'
  | 'PAYMENT_CONFIRMED'
  | 'COUNSELOR_MARK_COMPLETE'
  | 'CLIENT_MARK_COMPLETE'
  | 'AUTO_RELEASE'
  | 'CLIENT_DISPUTE'
  | 'DISPUTE_RESOLVED_NO_REFUND'
  | 'DISPUTE_RESOLVED_PARTIAL'
  | 'DISPUTE_RESOLVED_FULL'
  | 'ADMIN_REFUND'
  | 'CHARGEBACK_RECEIVED'

/**
 * Legal edges, and nothing else.
 *
 * RELEASED has no path back to REFUNDED: once money has left for the
 * counselor, a reversal is a chargeback or an admin clawback, not a refund.
 * CHARGED_BACK is reachable from a released escrow because chargeback rights
 * cannot be contracted away -- card networks allow roughly 120 days whatever
 * the platform's terms say.
 */
const LEGAL_TRANSITIONS: Readonly<Record<EscrowStatusName, readonly EscrowStatusName[]>> = {
  PENDING_PAYMENT: ['HELD'],
  HELD: ['RELEASED', 'DISPUTED', 'REFUNDED'],
  DISPUTED: ['RELEASED', 'PARTIALLY_REFUNDED', 'REFUNDED'],
  RELEASED: ['CHARGED_BACK'],
  PARTIALLY_REFUNDED: ['CHARGED_BACK'],
  REFUNDED: [],
  CHARGED_BACK: [],
}

export function canTransition(from: EscrowStatusName, to: EscrowStatusName): boolean {
  return LEGAL_TRANSITIONS[from]?.includes(to) ?? false
}

export function assertTransition(from: EscrowStatusName, to: EscrowStatusName): void {
  if (!canTransition(from, to)) {
    throw new Error(`Illegal escrow transition: ${from} -> ${to}`)
  }
}

export interface ReleaseCandidate {
  status: EscrowStatusName
  counselorCompletedAt: Date | null
  clientCompletedAt: Date | null
  autoReleaseAt: Date | null
}

/**
 * Whether an escrow is ready to release.
 *
 * Two paths: both parties confirmed, or the counselor confirmed and the
 * client's window elapsed. The client alone cannot release -- the counselor
 * has to claim delivery first. The window exists because clients in marital
 * crisis go quiet, and a counselor's money must not be stranded by a click
 * that never comes.
 */
export function shouldAutoRelease(escrow: ReleaseCandidate, now: Date): boolean {
  if (escrow.status !== 'HELD') return false
  if (!escrow.counselorCompletedAt) return false
  if (escrow.clientCompletedAt) return true
  return escrow.autoReleaseAt !== null && escrow.autoReleaseAt <= now
}
```

- [ ] **Step 4: Run the test and verify it passes**

Run: `npx jest __tests__/escrow-state.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/escrow/state.ts __tests__/escrow-state.test.ts
git commit -m "Add the escrow state machine"
```

---

### Task 3: Escrow schema and migration

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/<timestamp>_add_escrow_core/migration.sql`

**Interfaces:**
- Consumes: the existing `ProviderType` enum, `Counselor`, `CoachService`, `CoachTestimonial`.
- Produces: Prisma models `PlatformFeeSetting`, `ServiceScopeAgreement`, `EscrowTransaction`, `EscrowAuditTrail`, `SessionFeedback`; enums `EscrowStatus`, `EscrowActorClass`, `PaymentGateway`; new `Counselor` columns.

- [ ] **Step 1: Add the enums and models**

Append to `prisma/schema.prisma`:

```prisma
enum EscrowStatus {
  PENDING_PAYMENT
  HELD
  DISPUTED
  RELEASED
  PARTIALLY_REFUNDED
  REFUNDED
  CHARGED_BACK
}

/// Who caused a state change. A class rather than a user id, so the financial
/// record keeps the same identity decoupling as the clinical one.
enum EscrowActorClass {
  SYSTEM
  CLIENT
  COUNSELOR
  ADMIN
}

enum PaymentGateway {
  STRIPE_CONNECT
  FLUTTERWAVE
  PAYSTACK
}

/// The platform's cut, versioned rather than edited, so "what was our rate in
/// March, and who changed it" has an answer. Frozen onto each escrow row at
/// creation, so changing the default never rewrites what past bookings charged.
model PlatformFeeSetting {
  id     String @id @default(uuid()) @db.Uuid
  feeBps Int

  effectiveFrom DateTime  @db.Timestamptz(6)
  retiredAt     DateTime? @db.Timestamptz(6)

  changedByUserId String?
  note            String? @db.VarChar(300)

  createdAt DateTime @default(now()) @db.Timestamptz(6)

  @@index([retiredAt, effectiveFrom])
  @@map("platform_fee_settings")
}

/// What a service does and does not include, agreed before payment.
///
/// This is the prevention half of dispute handling. A counselor accepting work
/// they cannot deliver is a matching failure, and it is cheaper to prevent at
/// booking than to adjudicate afterwards. Versioned and content-hashed like
/// DisclosureDocument, so a counselor cannot rewrite the deliverable after a
/// client complains about it.
model ServiceScopeAgreement {
  id        String       @id @default(uuid()) @db.Uuid
  serviceId String
  service   CoachService @relation(fields: [serviceId], references: [id], onDelete: Cascade)

  version Int

  includedDeliverables String
  exclusions           String

  /// SHA-256 of includedDeliverables + "\n---\n" + exclusions.
  contentHash String @db.VarChar(64)

  effectiveFrom DateTime  @db.Timestamptz(6)
  retiredAt     DateTime? @db.Timestamptz(6)

  escrows EscrowTransaction[]

  createdAt DateTime @default(now()) @db.Timestamptz(6)

  @@unique([serviceId, version])
  @@index([serviceId, retiredAt])
  @@map("service_scope_agreements")
}

/// One booking's money.
///
/// Keyed on subjectId, never userId: a financial table carrying userId beside
/// counselorId would re-link identity to clinical engagement and undo
/// migration 20260831120000.
///
/// Funds sit in the platform's Stripe balance while HELD -- never in a MyVow
/// bank account, and never in the Wallet model, either of which would make the
/// platform a money transmitter.
model EscrowTransaction {
  id String @id @default(uuid()) @db.Uuid

  /// Pseudonymous proxy token, matching User.subjectId. No FK, by design.
  subjectId String @db.Uuid

  counselorId String    @db.Uuid
  counselor   Counselor @relation(fields: [counselorId], references: [id], onDelete: Restrict)

  /// Set once an engagement exists. Nullable because payment precedes it.
  counselingSessionId String? @db.Uuid

  serviceId String?
  service   CoachService? @relation(fields: [serviceId], references: [id], onDelete: SetNull)

  /// Snapshotted at booking so the agreed deliverable cannot move later.
  scopeAgreementId  String?                @db.Uuid
  scopeAgreement    ServiceScopeAgreement? @relation(fields: [scopeAgreementId], references: [id], onDelete: Restrict)
  scopeContentHash  String?                @db.VarChar(64)

  sourceCurrency String @db.VarChar(3)
  targetCurrency String @db.VarChar(3)

  /// Integer minor units throughout -- cents, kobo, and so on.
  grossAmountSourceCents Int
  grossAmountTargetCents Int
  exchangeRateApplied    Decimal @default(1) @db.Decimal(18, 8)

  /// Reserved for C2 counselor discounts, so adding them later needs no
  /// migration against a populated financial table.
  discountCents Int @default(0)

  /// Frozen at creation. Changing the platform default must never rewrite
  /// what a past booking charged.
  platformFeeBps       Int
  platformTakeCents    Int
  counselorPayoutCents Int

  paymentGateway    PaymentGateway @default(STRIPE_CONNECT)
  gatewayPaymentRef String         @unique @db.VarChar(100)
  gatewayTransferRef String?       @db.VarChar(100)
  gatewayRefundRef   String?       @db.VarChar(100)

  status EscrowStatus @default(PENDING_PAYMENT)

  counselorCompletedAt DateTime? @db.Timestamptz(6)
  clientCompletedAt    DateTime? @db.Timestamptz(6)
  /// Frozen when a claim is filed, so a claim at hour 71 is not overtaken.
  autoReleaseAt        DateTime? @db.Timestamptz(6)
  releasedAt           DateTime? @db.Timestamptz(6)
  refundedAt           DateTime? @db.Timestamptz(6)
  refundedCents        Int       @default(0)

  auditTrail EscrowAuditTrail[]
  feedback   SessionFeedback?

  createdAt DateTime @default(now()) @db.Timestamptz(6)
  updatedAt DateTime @updatedAt @db.Timestamptz(6)

  @@index([subjectId, createdAt])
  @@index([counselorId, status])
  @@index([status, autoReleaseAt])
  @@map("escrow_transactions")
}

/// Append-only financial audit trail, enforced by trigger rather than by
/// convention -- the same pattern as engagement_consents. A ledger that can be
/// edited is not a ledger.
model EscrowAuditTrail {
  id       String            @id @default(uuid()) @db.Uuid
  escrowId String            @db.Uuid
  escrow   EscrowTransaction @relation(fields: [escrowId], references: [id], onDelete: Restrict)

  previousStatus EscrowStatus?
  newStatus      EscrowStatus

  triggeredByAction String           @db.VarChar(50)
  actorClass        EscrowActorClass

  recordedAt DateTime @default(now()) @db.Timestamptz(6)

  @@index([escrowId, recordedAt])
  @@map("escrow_audit_trail")
}

/// How the client felt the engagement went, with a lane-split destination.
///
/// Pastoral coaches may have feedback published as a testimonial. Clinical
/// therapists may not: APA 5.05, ACA C.3.b and AAMFT all bar soliciting
/// testimonials from therapy clients, and a public review naming a therapist
/// discloses that the author received mental-health treatment. Clinical
/// feedback is stored unpublished and unattributed, and used only for vetting.
model SessionFeedback {
  id       String            @id @default(uuid()) @db.Uuid
  escrowId String            @unique @db.Uuid
  escrow   EscrowTransaction @relation(fields: [escrowId], references: [id], onDelete: Cascade)

  providerTypeAtFeedback ProviderType

  rating Int

  /// AES-256-GCM. What a client writes about counseling is the same class of
  /// material as a counseling message.
  encryptedBody Bytes?
  keyVersion    Int    @default(1)

  /// False for every clinical row, always.
  isPublishable Boolean @default(false)

  publishedTestimonialId String? @unique

  createdAt DateTime @default(now()) @db.Timestamptz(6)

  @@index([providerTypeAtFeedback, createdAt])
  @@map("session_feedback")
}
```

In the `Counselor` model, add beside the existing relation fields:

```prisma
  /// Stripe Connect (Express). Stripe holds the counselor's banking details
  /// and KYC; MyVow never sees them.
  stripeConnectAccountId String?   @unique @db.VarChar(100)
  stripeOnboardedAt      DateTime? @db.Timestamptz(6)
  /// False blocks booking. Taking money that cannot be paid out is worse than
  /// refusing the sale.
  payoutsEnabled         Boolean   @default(false)
  /// Overrides the platform default for negotiated and launch-partner rates.
  platformFeeBpsOverride Int?

  escrows EscrowTransaction[]
```

In the `CoachService` model, add:

```prisma
  scopeAgreements ServiceScopeAgreement[]
  escrows         EscrowTransaction[]
```

- [ ] **Step 2: Generate the migration**

Follow `docs/schema-changes.md`. Create the shadow database, then:

```bash
npx prisma migrate diff \
  --from-migrations prisma/migrations \
  --to-schema-datamodel prisma/schema.prisma \
  --shadow-database-url "$SHADOW_URL" \
  --script
```

Write the output into `prisma/migrations/20260902000000_add_escrow_core/migration.sql`, with this header:

```sql
-- Escrow core: the marketplace can take money, hold it in Stripe's balance
-- while a service is delivered, and pay the counselor on release.
--
-- Keyed on subjectId rather than userId so a financial dump carries no
-- identity, and never touching the Wallet model, because a counselor balance
-- accruing there would make the platform a money transmitter.
```

- [ ] **Step 3: Add the immutability trigger**

Append to the same migration file:

```sql
-- Append-only, the same guarantee engagement_consents has. A financial audit
-- trail that can be edited after the fact is not evidence of anything.
CREATE OR REPLACE FUNCTION reject_escrow_audit_mutation() RETURNS TRIGGER AS $fn$
BEGIN
  RAISE EXCEPTION 'escrow_audit_trail is append-only (attempted %)', TG_OP;
END;
$fn$ LANGUAGE plpgsql;

CREATE TRIGGER escrow_audit_trail_immutable
  BEFORE UPDATE OR DELETE ON escrow_audit_trail
  FOR EACH ROW EXECUTE FUNCTION reject_escrow_audit_mutation();

-- Seed the platform fee at 17%.
INSERT INTO platform_fee_settings (id, "feeBps", "effectiveFrom", note)
VALUES (gen_random_uuid(), 1700, now(), 'Initial platform rate');
```

- [ ] **Step 4: Apply and verify**

```bash
npx prisma migrate deploy
npx prisma generate
npm run db:check
```

Expected: migration applies, `db:check` reports no drift.

Then prove the trigger fires — do not skip this, it is the guarantee the task exists for:

```bash
npx prisma db execute --stdin <<< "UPDATE escrow_audit_trail SET \"actorClass\" = 'ADMIN';"
```

Expected: **fails** with `escrow_audit_trail is append-only (attempted UPDATE)`. (With no rows the statement succeeds trivially; insert one probe row first via `prisma studio` or a short node script, then delete it by disabling the trigger, as done for `engagement_consents`.)

- [ ] **Step 5: Commit**

```bash
git add prisma/schema.prisma prisma/migrations
git commit -m "Add escrow core schema with an append-only audit trail"
```

---

### Task 4: Stripe adapter

Everything Stripe-shaped behind one interface, so the ledger is testable with no credentials and no network. This repo has **no Stripe keys**, so this boundary is what makes the rest of Phase 1 verifiable.

**Files:**
- Create: `src/lib/escrow/gateway.ts`
- Create: `src/lib/escrow/stripe-gateway.ts`
- Test: `__tests__/escrow-gateway.test.ts`

**Interfaces:**
- Consumes: the existing `stripe` client from `@/lib/stripe`.
- Produces:
  - `interface PaymentGatewayAdapter` with `createCheckout`, `transferToCounselor`, `refundToClient`, `createOnboardingLink`, `isPayoutReady`
  - `stripeGateway: PaymentGatewayAdapter`
  - `class FakeGateway implements PaymentGatewayAdapter` (exported from `gateway.ts` for tests)

- [ ] **Step 1: Write the interface and the fake**

Create `src/lib/escrow/gateway.ts`:

```ts
/**
 * The boundary between escrow logic and a payment processor.
 *
 * Everything Stripe-shaped lives behind this interface so the ledger, the
 * state machine and the money arithmetic are all testable with no credentials
 * and no network. It is also where a Flutterwave or Paystack adapter will
 * slot in for the Africa rollout without the ledger changing.
 */

export interface CheckoutRequest {
  escrowId: string
  amountCents: number
  currency: string
  productName: string
  clientEmail: string
  successUrl: string
  cancelUrl: string
}

export interface PaymentGatewayAdapter {
  /** Hosted checkout. Card data never reaches MyVow. */
  createCheckout(req: CheckoutRequest): Promise<{ checkoutUrl: string; paymentRef: string }>

  /** Moves the counselor's share out of the platform balance on release. */
  transferToCounselor(req: {
    connectAccountId: string
    amountCents: number
    currency: string
    escrowId: string
  }): Promise<{ transferRef: string }>

  refundToClient(req: {
    paymentRef: string
    amountCents: number
    escrowId: string
  }): Promise<{ refundRef: string }>

  /** Stripe-hosted Express onboarding; MyVow never sees banking details. */
  createOnboardingLink(req: {
    connectAccountId: string
    returnUrl: string
    refreshUrl: string
  }): Promise<{ url: string }>

  isPayoutReady(connectAccountId: string): Promise<boolean>
}

/**
 * In-memory adapter for tests. Records what it was asked to do so a test can
 * assert on it, and can be told to fail so the "transfer failed" path is
 * exercisable.
 */
export class FakeGateway implements PaymentGatewayAdapter {
  transfers: { connectAccountId: string; amountCents: number; escrowId: string }[] = []
  refunds: { paymentRef: string; amountCents: number; escrowId: string }[] = []
  failTransfers = false

  async createCheckout(req: CheckoutRequest) {
    return { checkoutUrl: `https://fake.test/checkout/${req.escrowId}`, paymentRef: `pi_fake_${req.escrowId}` }
  }

  async transferToCounselor(req: {
    connectAccountId: string
    amountCents: number
    currency: string
    escrowId: string
  }) {
    if (this.failTransfers) throw new Error('transfer failed')
    this.transfers.push({
      connectAccountId: req.connectAccountId,
      amountCents: req.amountCents,
      escrowId: req.escrowId,
    })
    return { transferRef: `tr_fake_${this.transfers.length}` }
  }

  async refundToClient(req: { paymentRef: string; amountCents: number; escrowId: string }) {
    this.refunds.push(req)
    return { refundRef: `re_fake_${this.refunds.length}` }
  }

  async createOnboardingLink() {
    return { url: 'https://fake.test/onboarding' }
  }

  async isPayoutReady() {
    return true
  }
}
```

- [ ] **Step 2: Write the Stripe implementation**

Create `src/lib/escrow/stripe-gateway.ts`:

```ts
import { stripe } from '@/lib/stripe'
import type { PaymentGatewayAdapter, CheckoutRequest } from '@/lib/escrow/gateway'

/**
 * Stripe Connect, separate charges and transfers.
 *
 * The client is charged to the PLATFORM account, so funds land in the
 * platform's Stripe balance and stay there while the escrow is HELD. On
 * release a Transfer moves the counselor's share to their connected account.
 *
 * This is the pattern that keeps MyVow out of money transmission: Stripe holds
 * the funds throughout and remains the licensed party. Destination charges
 * would split at payment time and leave nothing to hold; manual capture would
 * expire in about seven days, well before a booking made three weeks out.
 *
 * NOT YET VERIFIED against a live Stripe account -- this repo has no Stripe
 * credentials. Everything on the other side of the adapter interface is
 * tested; these calls are not.
 */
export const stripeGateway: PaymentGatewayAdapter = {
  async createCheckout(req: CheckoutRequest) {
    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      customer_email: req.clientEmail,
      line_items: [
        {
          price_data: {
            currency: req.currency.toLowerCase(),
            product_data: { name: req.productName },
            unit_amount: req.amountCents,
          },
          quantity: 1,
        },
      ],
      // Read back by the webhook to find the escrow row.
      metadata: { type: 'counseling_escrow', escrowId: req.escrowId },
      success_url: req.successUrl,
      cancel_url: req.cancelUrl,
    })

    if (!session.url) throw new Error('Stripe returned a checkout session with no URL')
    return { checkoutUrl: session.url, paymentRef: session.id }
  },

  async transferToCounselor(req) {
    const transfer = await stripe.transfers.create(
      {
        amount: req.amountCents,
        currency: req.currency.toLowerCase(),
        destination: req.connectAccountId,
        transfer_group: req.escrowId,
      },
      // Stripe deduplicates on this key, so a retried release cannot pay twice.
      { idempotencyKey: `escrow-release-${req.escrowId}` }
    )
    return { transferRef: transfer.id }
  },

  async refundToClient(req) {
    const session = await stripe.checkout.sessions.retrieve(req.paymentRef)
    const paymentIntent = session.payment_intent
    if (typeof paymentIntent !== 'string') {
      throw new Error(`No payment intent on session ${req.paymentRef}`)
    }
    const refund = await stripe.refunds.create(
      { payment_intent: paymentIntent, amount: req.amountCents },
      { idempotencyKey: `escrow-refund-${req.escrowId}-${req.amountCents}` }
    )
    return { refundRef: refund.id }
  },

  async createOnboardingLink(req) {
    const link = await stripe.accountLinks.create({
      account: req.connectAccountId,
      return_url: req.returnUrl,
      refresh_url: req.refreshUrl,
      type: 'account_onboarding',
    })
    return { url: link.url }
  },

  async isPayoutReady(connectAccountId: string) {
    const account = await stripe.accounts.retrieve(connectAccountId)
    return account.charges_enabled === true && account.payouts_enabled === true
  },
}
```

- [ ] **Step 3: Write the test**

Create `__tests__/escrow-gateway.test.ts`:

```ts
import { FakeGateway } from '@/lib/escrow/gateway'

describe('FakeGateway', () => {
  it('records transfers so tests can assert on them', async () => {
    const gateway = new FakeGateway()
    await gateway.transferToCounselor({
      connectAccountId: 'acct_1',
      amountCents: 16600,
      currency: 'USD',
      escrowId: 'e1',
    })
    expect(gateway.transfers).toEqual([
      { connectAccountId: 'acct_1', amountCents: 16600, escrowId: 'e1' },
    ])
  })

  it('can be told to fail, so the transfer-failure path is testable', async () => {
    const gateway = new FakeGateway()
    gateway.failTransfers = true
    await expect(
      gateway.transferToCounselor({
        connectAccountId: 'acct_1',
        amountCents: 100,
        currency: 'USD',
        escrowId: 'e1',
      })
    ).rejects.toThrow('transfer failed')
  })
})
```

- [ ] **Step 4: Run and typecheck**

Run: `npx jest __tests__/escrow-gateway.test.ts && npx tsc --noEmit`
Expected: PASS, no type errors.

- [ ] **Step 5: Commit**

```bash
git add src/lib/escrow/gateway.ts src/lib/escrow/stripe-gateway.ts __tests__/escrow-gateway.test.ts
git commit -m "Put Stripe behind an adapter so the ledger is testable"
```

---

### Task 5: Escrow ledger service

The only place escrow rows change. Every transition goes through `assertTransition` and writes an audit row.

**Files:**
- Create: `src/lib/escrow/ledger.ts`
- Create: `src/lib/escrow/scope.ts`
- Test: `__tests__/escrow-scope.test.ts`

**Interfaces:**
- Consumes: `splitFee`, `splitRefund` from `@/lib/escrow/money`; `assertTransition`, `shouldAutoRelease`, `EscrowStatusName` from `@/lib/escrow/state`; `PaymentGatewayAdapter` from `@/lib/escrow/gateway`.
- Produces:
  - from `scope.ts`: `hashScope(includedDeliverables: string, exclusions: string): string`, `activeScopeFor(serviceId: string)`
  - from `ledger.ts`: `activePlatformFeeBps(counselorId: string): Promise<number>`, `createBooking(...)`, `markCounselorComplete(...)`, `markClientComplete(...)`, `releaseEscrow(...)`, `refundEscrow(...)`, `transitionEscrow(...)`

- [ ] **Step 1: Write the scope helper and its test**

Create `src/lib/escrow/scope.ts`:

```ts
import crypto from 'crypto'
import { PrismaClient, type ServiceScopeAgreement } from '@prisma/client'

const prisma = new PrismaClient()

/**
 * Content hash of a scope agreement.
 *
 * Snapshotted onto the escrow row at booking so a counselor cannot rewrite
 * what they promised after a client complains about it. Same construction as
 * hashDisclosureBody in src/lib/consent.ts.
 */
export function hashScope(includedDeliverables: string, exclusions: string): string {
  return crypto
    .createHash('sha256')
    .update(`${includedDeliverables}\n---\n${exclusions}`, 'utf8')
    .digest('hex')
}

/**
 * The scope agreement a client must accept for this service right now, or null
 * if the counselor has not written one.
 *
 * Null is permitted: services predate this feature. A booking without a scope
 * agreement is allowed but is recorded as such, and a dispute on one has no
 * written reference -- which is the argument for counselors filling them in.
 */
export async function activeScopeFor(serviceId: string): Promise<ServiceScopeAgreement | null> {
  return prisma.serviceScopeAgreement.findFirst({
    where: { serviceId, retiredAt: null, effectiveFrom: { lte: new Date() } },
    orderBy: { version: 'desc' },
  })
}
```

Create `__tests__/escrow-scope.test.ts`:

```ts
import { hashScope } from '@/lib/escrow/scope'

describe('hashScope', () => {
  it('is stable', () => {
    expect(hashScope('a', 'b')).toBe(hashScope('a', 'b'))
  })

  it('produces a 64-character hex digest', () => {
    expect(hashScope('a', 'b')).toMatch(/^[0-9a-f]{64}$/)
  })

  it('changes when the deliverables change', () => {
    expect(hashScope('four sessions', 'no legal advice')).not.toBe(
      hashScope('three sessions', 'no legal advice')
    )
  })

  it('changes when only the exclusions change', () => {
    expect(hashScope('four sessions', 'no legal advice')).not.toBe(
      hashScope('four sessions', 'no legal or financial advice')
    )
  })

  // Without a separator, ("ab","c") and ("a","bc") would collide, and a
  // counselor could move a promise into the exclusions without the hash moving.
  it('does not collide when text moves across the boundary', () => {
    expect(hashScope('ab', 'c')).not.toBe(hashScope('a', 'bc'))
  })
})
```

- [ ] **Step 2: Run the scope test**

Run: `npx jest __tests__/escrow-scope.test.ts`
Expected: PASS.

- [ ] **Step 3: Write the ledger**

Create `src/lib/escrow/ledger.ts`:

```ts
import { PrismaClient, type EscrowStatus, type EscrowActorClass } from '@prisma/client'
import { splitFee, splitRefund, DEFAULT_PLATFORM_FEE_BPS } from '@/lib/escrow/money'
import { assertTransition, type EscrowStatusName } from '@/lib/escrow/state'
import type { PaymentGatewayAdapter } from '@/lib/escrow/gateway'
import { activeScopeFor } from '@/lib/escrow/scope'

const prisma = new PrismaClient()

/** How long a client has to confirm or dispute after the counselor delivers. */
export const CLIENT_WINDOW_HOURS = 72

/**
 * The fee this counselor is on: their override, else the active platform
 * setting, else the compiled-in default.
 */
export async function activePlatformFeeBps(counselorId: string): Promise<number> {
  const counselor = await prisma.counselor.findUnique({
    where: { id: counselorId },
    select: { platformFeeBpsOverride: true },
  })
  if (counselor?.platformFeeBpsOverride != null) return counselor.platformFeeBpsOverride

  const setting = await prisma.platformFeeSetting.findFirst({
    where: { retiredAt: null, effectiveFrom: { lte: new Date() } },
    orderBy: { effectiveFrom: 'desc' },
  })
  return setting?.feeBps ?? DEFAULT_PLATFORM_FEE_BPS
}

/**
 * Moves an escrow to a new status.
 *
 * The ONLY place status changes. Validates the edge against the state machine
 * and writes the audit row in the same transaction, so a state change without
 * a trail is not expressible.
 */
export async function transitionEscrow(input: {
  escrowId: string
  to: EscrowStatusName
  action: string
  actorClass: EscrowActorClass
  data?: Record<string, unknown>
}): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const escrow = await tx.escrowTransaction.findUnique({
      where: { id: input.escrowId },
      select: { status: true },
    })
    if (!escrow) throw new Error(`Unknown escrow ${input.escrowId}`)

    // A no-op rather than an error: webhooks are delivered more than once, and
    // a duplicate must not fail the caller or write a second audit row.
    if (escrow.status === input.to) return

    assertTransition(escrow.status as EscrowStatusName, input.to)

    await tx.escrowTransaction.update({
      where: { id: input.escrowId },
      data: { status: input.to as EscrowStatus, ...(input.data ?? {}) },
    })

    await tx.escrowAuditTrail.create({
      data: {
        escrowId: input.escrowId,
        previousStatus: escrow.status,
        newStatus: input.to as EscrowStatus,
        triggeredByAction: input.action,
        actorClass: input.actorClass,
      },
    })
  })
}

/**
 * Creates a PENDING_PAYMENT escrow and a hosted checkout session.
 *
 * Refuses if the counselor cannot be paid out. Taking money that cannot reach
 * its destination is worse than refusing the sale.
 */
export async function createBooking(input: {
  subjectId: string
  counselorId: string
  serviceId: string
  amountCents: number
  currency: string
  productName: string
  clientEmail: string
  successUrl: string
  cancelUrl: string
  gateway: PaymentGatewayAdapter
}): Promise<{ escrowId: string; checkoutUrl: string }> {
  const counselor = await prisma.counselor.findUnique({
    where: { id: input.counselorId },
    select: { id: true, isApproved: true, payoutsEnabled: true },
  })
  if (!counselor) throw new Error(`Unknown counselor ${input.counselorId}`)
  if (!counselor.isApproved) throw new Error('Counselor is not approved')
  if (!counselor.payoutsEnabled) {
    throw new Error('Counselor has not completed payout onboarding')
  }

  const feeBps = await activePlatformFeeBps(input.counselorId)
  const { platformTakeCents, counselorPayoutCents } = splitFee(input.amountCents, feeBps)
  const scope = await activeScopeFor(input.serviceId)

  const escrow = await prisma.escrowTransaction.create({
    data: {
      subjectId: input.subjectId,
      counselorId: input.counselorId,
      serviceId: input.serviceId,
      scopeAgreementId: scope?.id ?? null,
      scopeContentHash: scope?.contentHash ?? null,
      sourceCurrency: input.currency,
      targetCurrency: input.currency,
      grossAmountSourceCents: input.amountCents,
      grossAmountTargetCents: input.amountCents,
      platformFeeBps: feeBps,
      platformTakeCents,
      counselorPayoutCents,
      // Replaced with the real reference once checkout exists.
      gatewayPaymentRef: `pending_${crypto.randomUUID()}`,
    },
    select: { id: true },
  })

  const { checkoutUrl, paymentRef } = await input.gateway.createCheckout({
    escrowId: escrow.id,
    amountCents: input.amountCents,
    currency: input.currency,
    productName: input.productName,
    clientEmail: input.clientEmail,
    successUrl: input.successUrl,
    cancelUrl: input.cancelUrl,
  })

  await prisma.escrowTransaction.update({
    where: { id: escrow.id },
    data: { gatewayPaymentRef: paymentRef },
  })

  return { escrowId: escrow.id, checkoutUrl }
}

/** Counselor declares delivery, opening the client's window. */
export async function markCounselorComplete(escrowId: string): Promise<void> {
  const now = new Date()
  await prisma.escrowTransaction.update({
    where: { id: escrowId },
    data: {
      counselorCompletedAt: now,
      autoReleaseAt: new Date(now.getTime() + CLIENT_WINDOW_HOURS * 3600_000),
    },
  })
}

/** Client confirms. Does not release on its own -- the counselor must claim delivery. */
export async function markClientComplete(escrowId: string): Promise<void> {
  await prisma.escrowTransaction.update({
    where: { id: escrowId },
    data: { clientCompletedAt: new Date() },
  })
}

/**
 * Transfers the counselor's share and marks the escrow released.
 *
 * The transfer happens BEFORE the status change. If it throws, the escrow
 * stays HELD and can be retried -- a RELEASED row with no transfer reference
 * would be a lie in the ledger.
 */
export async function releaseEscrow(input: {
  escrowId: string
  action: string
  actorClass: EscrowActorClass
  gateway: PaymentGatewayAdapter
}): Promise<void> {
  const escrow = await prisma.escrowTransaction.findUnique({
    where: { id: input.escrowId },
    select: {
      id: true,
      status: true,
      counselorPayoutCents: true,
      refundedCents: true,
      targetCurrency: true,
      counselor: { select: { stripeConnectAccountId: true } },
    },
  })
  if (!escrow) throw new Error(`Unknown escrow ${input.escrowId}`)

  const connectAccountId = escrow.counselor.stripeConnectAccountId
  if (!connectAccountId) throw new Error('Counselor has no connected account')

  const payout = escrow.counselorPayoutCents
  if (payout > 0) {
    const { transferRef } = await input.gateway.transferToCounselor({
      connectAccountId,
      amountCents: payout,
      currency: escrow.targetCurrency,
      escrowId: escrow.id,
    })
    await prisma.escrowTransaction.update({
      where: { id: escrow.id },
      data: { gatewayTransferRef: transferRef },
    })
  }

  await transitionEscrow({
    escrowId: escrow.id,
    to: 'RELEASED',
    action: input.action,
    actorClass: input.actorClass,
    data: { releasedAt: new Date() },
  })
}

/**
 * Refunds the client, in whole or in part.
 *
 * Only reachable from HELD or DISPUTED; the state machine rejects a refund on
 * a released escrow, where the remedy is a chargeback or an admin clawback.
 */
export async function refundEscrow(input: {
  escrowId: string
  refundBps: number
  action: string
  actorClass: EscrowActorClass
  gateway: PaymentGatewayAdapter
}): Promise<{ clientRefundCents: number }> {
  const escrow = await prisma.escrowTransaction.findUnique({
    where: { id: input.escrowId },
    select: {
      id: true,
      grossAmountSourceCents: true,
      platformTakeCents: true,
      counselorPayoutCents: true,
      gatewayPaymentRef: true,
    },
  })
  if (!escrow) throw new Error(`Unknown escrow ${input.escrowId}`)

  const split = splitRefund({
    grossCents: escrow.grossAmountSourceCents,
    platformTakeCents: escrow.platformTakeCents,
    counselorPayoutCents: escrow.counselorPayoutCents,
    refundBps: input.refundBps,
  })

  const { refundRef } = await input.gateway.refundToClient({
    paymentRef: escrow.gatewayPaymentRef,
    amountCents: split.clientRefundCents,
    escrowId: escrow.id,
  })

  await transitionEscrow({
    escrowId: escrow.id,
    to: input.refundBps >= 10_000 ? 'REFUNDED' : 'PARTIALLY_REFUNDED',
    action: input.action,
    actorClass: input.actorClass,
    data: {
      gatewayRefundRef: refundRef,
      refundedAt: new Date(),
      refundedCents: split.clientRefundCents,
    },
  })

  return { clientRefundCents: split.clientRefundCents }
}
```

- [ ] **Step 4: Typecheck**

Run: `npx tsc --noEmit`
Expected: no errors. Add `import crypto from 'crypto'` at the top of `ledger.ts` if the compiler asks for it.

- [ ] **Step 5: Commit**

```bash
git add src/lib/escrow/ledger.ts src/lib/escrow/scope.ts __tests__/escrow-scope.test.ts
git commit -m "Add the escrow ledger service"
```

---

### Task 6: Connect onboarding, checkout, webhook and completion routes

**Files:**
- Create: `src/app/api/counseling/booking/route.ts`
- Create: `src/app/api/counseling/booking/[escrowId]/complete/route.ts`
- Create: `src/app/api/counselor/connect/onboard/route.ts`
- Create: `src/app/api/cron/release-escrow/route.ts`
- Create: `vercel.json`
- Modify: `src/app/api/webhooks/stripe/route.ts`
- Modify: `.env.example`

**Interfaces:**
- Consumes: everything from `@/lib/escrow/ledger`, `stripeGateway` from `@/lib/escrow/stripe-gateway`, `authOptions`, `prisma`.
- Produces: `POST /api/counseling/booking`, `POST /api/counseling/booking/[escrowId]/complete`, `POST /api/counselor/connect/onboard`, `POST /api/cron/release-escrow`.

- [ ] **Step 1: Booking route**

Create `src/app/api/counseling/booking/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { createBooking } from '@/lib/escrow/ledger'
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

  // Subject and price both come from the server. A price in the request body
  // would let a client name their own.
  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { subjectId: true },
  })
  if (!user?.subjectId) {
    return NextResponse.json({ error: 'Account is not provisioned' }, { status: 409 })
  }

  const service = await prisma.coachService.findUnique({
    where: { id: parsed.data.serviceId },
    select: { id: true, title: true, price: true, currency: true },
  })
  if (!service) return NextResponse.json({ error: 'Unknown service' }, { status: 404 })

  const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'

  try {
    const { escrowId, checkoutUrl } = await createBooking({
      subjectId: user.subjectId,
      counselorId: parsed.data.counselorId,
      serviceId: service.id,
      amountCents: Math.round(Number(service.price) * 100),
      currency: service.currency,
      productName: service.title,
      clientEmail: session.user.email,
      successUrl: `${baseUrl}/counseling/booking/success?escrow=${'{'}CHECKOUT_SESSION_ID{'}'}`,
      cancelUrl: `${baseUrl}/coach`,
      gateway: stripeGateway,
    })
    return NextResponse.json({ escrowId, checkoutUrl }, { status: 201 })
  } catch (err) {
    // Can name an unapproved or un-onboarded counselor, so it is logged only.
    console.error('[booking] failed', err)
    return NextResponse.json({ error: 'Could not start this booking.' }, { status: 500 })
  }
}
```

- [ ] **Step 2: Completion route**

Create `src/app/api/counseling/booking/[escrowId]/complete/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import {
  markClientComplete,
  markCounselorComplete,
  releaseEscrow,
} from '@/lib/escrow/ledger'
import { shouldAutoRelease } from '@/lib/escrow/state'
import { stripeGateway } from '@/lib/escrow/stripe-gateway'
import { encryptToBytes, PHI_KEY_VERSION } from '@/lib/encryption'

const bodySchema = z.object({
  role: z.enum(['CLIENT', 'COUNSELOR']),
  rating: z.number().int().min(1).max(5).optional(),
  feedback: z.string().max(2000).optional(),
})

export async function POST(
  req: Request,
  { params }: { params: Promise<{ escrowId: string }> }
) {
  const { escrowId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })

  const escrow = await prisma.escrowTransaction.findUnique({
    where: { id: escrowId },
    select: {
      id: true,
      status: true,
      subjectId: true,
      counselorCompletedAt: true,
      clientCompletedAt: true,
      autoReleaseAt: true,
      counselor: { select: { userId: true, providerType: true } },
    },
  })
  if (!escrow) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true, subjectId: true },
  })

  // Authorisation is by party, not by role name in the body.
  if (parsed.data.role === 'CLIENT' && user?.subjectId !== escrow.subjectId) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }
  if (parsed.data.role === 'COUNSELOR' && user?.id !== escrow.counselor.userId) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  if (parsed.data.role === 'COUNSELOR') {
    await markCounselorComplete(escrowId)
  } else {
    await markClientComplete(escrowId)

    // Feedback is prompted but never blocks release. A review extracted as the
    // price of finishing is a bad review, and blocking money on it hands
    // someone leverage nobody should have.
    if (parsed.data.rating) {
      const isPastoral = escrow.counselor.providerType === 'PASTORAL_COACH'
      await prisma.sessionFeedback.upsert({
        where: { escrowId },
        create: {
          escrowId,
          providerTypeAtFeedback: escrow.counselor.providerType,
          rating: parsed.data.rating,
          encryptedBody: parsed.data.feedback ? encryptToBytes(parsed.data.feedback) : null,
          keyVersion: PHI_KEY_VERSION,
          // Clinical feedback is never publishable: APA 5.05 and equivalents
          // bar soliciting testimonials from therapy clients.
          isPublishable: isPastoral,
        },
        update: {},
      })
    }
  }

  const fresh = await prisma.escrowTransaction.findUnique({
    where: { id: escrowId },
    select: {
      status: true,
      counselorCompletedAt: true,
      clientCompletedAt: true,
      autoReleaseAt: true,
    },
  })

  if (fresh && shouldAutoRelease({ ...fresh, status: fresh.status }, new Date())) {
    await releaseEscrow({
      escrowId,
      action: 'BOTH_PARTIES_COMPLETE',
      actorClass: 'SYSTEM',
      gateway: stripeGateway,
    })
  }

  return NextResponse.json({ ok: true })
}
```

- [ ] **Step 3: Connect onboarding route**

Create `src/app/api/counselor/connect/onboard/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { stripe } from '@/lib/stripe'
import { stripeGateway } from '@/lib/escrow/stripe-gateway'

/**
 * Starts or resumes Stripe Express onboarding.
 *
 * Stripe collects the counselor's identity and bank details on its own hosted
 * pages and files their 1099s. MyVow never sees any of it, which is the point:
 * counselor banking data is a liability we have no reason to hold.
 */
export async function POST() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true },
  })
  const counselor = user
    ? await prisma.counselor.findUnique({
        where: { userId: user.id },
        select: { id: true, emailAddress: true, stripeConnectAccountId: true },
      })
    : null
  if (!counselor) return NextResponse.json({ error: 'Not a counselor' }, { status: 403 })

  const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'

  try {
    let accountId = counselor.stripeConnectAccountId
    if (!accountId) {
      const account = await stripe.accounts.create({
        type: 'express',
        email: counselor.emailAddress,
        capabilities: { transfers: { requested: true } },
      })
      accountId = account.id
      await prisma.counselor.update({
        where: { id: counselor.id },
        data: { stripeConnectAccountId: accountId },
      })
    }

    const { url } = await stripeGateway.createOnboardingLink({
      connectAccountId: accountId,
      returnUrl: `${baseUrl}/coach/provider-dashboard?onboarding=done`,
      refreshUrl: `${baseUrl}/coach/provider-dashboard?onboarding=retry`,
    })
    return NextResponse.json({ url })
  } catch (err) {
    console.error('[connect] onboarding failed', err)
    return NextResponse.json({ error: 'Could not start onboarding.' }, { status: 500 })
  }
}
```

- [ ] **Step 4: Extend the existing webhook**

In `src/app/api/webhooks/stripe/route.ts`, add these imports:

```ts
import { transitionEscrow } from '@/lib/escrow/ledger'
```

Inside the `case 'checkout.session.completed':` block, after the existing shop handling, add:

```ts
      if (session.metadata?.type === 'counseling_escrow' && session.metadata.escrowId) {
        // Idempotent: transitionEscrow no-ops when the status already matches,
        // so a redelivered event produces one state change and one audit row.
        await transitionEscrow({
          escrowId: session.metadata.escrowId,
          to: 'HELD',
          action: 'PAYMENT_CONFIRMED',
          actorClass: 'SYSTEM',
        })
      }
```

Add a new case alongside the existing ones, so a chargeback after payout is recorded rather than silently absorbed:

```ts
    case 'charge.dispute.created': {
      const dispute = event.data.object as Stripe.Dispute
      const escrow = await prisma.escrowTransaction.findFirst({
        where: { gatewayTransferRef: { not: null }, id: dispute.metadata?.escrowId ?? undefined },
        select: { id: true },
      })
      if (escrow) {
        // Chargeback rights cannot be contracted away -- card networks allow
        // roughly 120 days whatever our terms say. Recording it keeps the loss
        // visible instead of surfacing as a reconciliation hole.
        await transitionEscrow({
          escrowId: escrow.id,
          to: 'CHARGED_BACK',
          action: 'CHARGEBACK_RECEIVED',
          actorClass: 'SYSTEM',
        })
      }
      break
    }
```

- [ ] **Step 5: Auto-release route and scheduler**

Create `src/app/api/cron/release-escrow/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { shouldAutoRelease } from '@/lib/escrow/state'
import { releaseEscrow } from '@/lib/escrow/ledger'
import { stripeGateway } from '@/lib/escrow/stripe-gateway'

/**
 * Releases escrows whose client window has elapsed.
 *
 * Fails safe: if this never runs, nothing auto-releases and funds stay held.
 * That is the right direction to fail, but silent non-release is the quiet
 * failure here, so the response reports counts for monitoring.
 */
export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const now = new Date()
  const candidates = await prisma.escrowTransaction.findMany({
    where: { status: 'HELD', autoReleaseAt: { lte: now }, counselorCompletedAt: { not: null } },
    select: {
      id: true,
      status: true,
      counselorCompletedAt: true,
      clientCompletedAt: true,
      autoReleaseAt: true,
    },
    take: 200,
  })

  let released = 0
  let failed = 0
  for (const candidate of candidates) {
    if (!shouldAutoRelease({ ...candidate, status: candidate.status }, now)) continue
    try {
      await releaseEscrow({
        escrowId: candidate.id,
        action: 'AUTO_RELEASE',
        actorClass: 'SYSTEM',
        gateway: stripeGateway,
      })
      released++
    } catch (err) {
      // Leave it HELD and retry next run rather than marking a release that
      // did not happen.
      console.error('[cron] release failed', candidate.id, err)
      failed++
    }
  }

  return NextResponse.json({ considered: candidates.length, released, failed })
}
```

Create `vercel.json`:

```json
{
  "crons": [
    {
      "path": "/api/cron/release-escrow",
      "schedule": "0 * * * *"
    }
  ]
}
```

Append to `.env.example`:

```
# Shared secret for the scheduled escrow release route. Generate with:
#   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
CRON_SECRET=

# Stripe Connect. STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET are also
# required; escrow additionally needs Connect enabled on the account.
STRIPE_CONNECT_CLIENT_ID=
```

- [ ] **Step 6: Verify**

```bash
npx tsc --noEmit
npm test
```

Expected: no type errors, all tests pass.

Then, with the dev server running:

```bash
curl -s -o /dev/null -w '%{http_code}\n' -X POST http://localhost:3000/api/cron/release-escrow
```

Expected: `401` — the route is not open.

```bash
curl -s -o /dev/null -w '%{http_code}\n' -X POST http://localhost:3000/api/counseling/booking \
  -H 'Content-Type: application/json' -d '{"counselorId":"00000000-0000-0000-0000-000000000000","serviceId":"x"}'
```

Expected: `401` — unauthenticated booking is refused.

**State plainly in the commit message that Stripe calls are unverified**, because this repo has no Stripe credentials.

- [ ] **Step 7: Commit**

```bash
git add src/app/api/counseling/booking src/app/api/counselor src/app/api/cron src/app/api/webhooks/stripe/route.ts vercel.json .env.example
git commit -m "Wire escrow booking, completion, webhook and auto-release"
```

---

### Task 7: Counselor scope agreement editor and admin fee page

**Files:**
- Create: `src/app/api/counselor/services/[serviceId]/scope/route.ts`
- Create: `src/app/api/admin/platform-fee/route.ts`
- Create: `src/app/admin/platform-fee/page.tsx`

**Interfaces:**
- Consumes: `hashScope` from `@/lib/escrow/scope`.
- Produces: `POST /api/counselor/services/[serviceId]/scope`, `GET`/`POST /api/admin/platform-fee`.

- [ ] **Step 1: Scope agreement route**

Create `src/app/api/counselor/services/[serviceId]/scope/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { hashScope } from '@/lib/escrow/scope'

const bodySchema = z.object({
  includedDeliverables: z.string().min(20).max(4000),
  exclusions: z.string().min(10).max(4000),
})

/**
 * Publishes a new scope agreement version.
 *
 * Never edits: a new version is inserted and the previous one retired, so a
 * booking made under the old text keeps pointing at the old text.
 */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ serviceId: string }> }
) {
  const { serviceId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Describe both what is included and what is not.' },
      { status: 400 }
    )
  }

  const service = await prisma.coachService.findUnique({
    where: { id: serviceId },
    select: { id: true, profile: { select: { userId: true } } },
  })
  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true },
  })
  if (!service || service.profile.userId !== user?.id) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const latest = await prisma.serviceScopeAgreement.findFirst({
    where: { serviceId },
    orderBy: { version: 'desc' },
    select: { id: true, version: true },
  })

  const created = await prisma.$transaction(async (tx) => {
    if (latest) {
      await tx.serviceScopeAgreement.update({
        where: { id: latest.id },
        data: { retiredAt: new Date() },
      })
    }
    return tx.serviceScopeAgreement.create({
      data: {
        serviceId,
        version: (latest?.version ?? 0) + 1,
        includedDeliverables: parsed.data.includedDeliverables,
        exclusions: parsed.data.exclusions,
        contentHash: hashScope(parsed.data.includedDeliverables, parsed.data.exclusions),
        effectiveFrom: new Date(),
      },
      select: { id: true, version: true },
    })
  })

  return NextResponse.json(created, { status: 201 })
}
```

- [ ] **Step 2: Admin fee route**

Create `src/app/api/admin/platform-fee/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'

const bodySchema = z.object({
  feeBps: z.number().int().min(0).max(5000),
  note: z.string().max(300).optional(),
})

export async function GET() {
  const current = await prisma.platformFeeSetting.findFirst({
    where: { retiredAt: null },
    orderBy: { effectiveFrom: 'desc' },
  })
  const history = await prisma.platformFeeSetting.findMany({
    orderBy: { effectiveFrom: 'desc' },
    take: 20,
  })
  return NextResponse.json({ current, history })
}

/**
 * Changes the platform rate by inserting a new version and retiring the old
 * one. Never an update: "what was our rate in March, and who changed it" has
 * to have an answer, and rates already frozen onto escrow rows are untouched.
 *
 * Capped at 5000 bps. A platform fee above 50% is far more likely to be a
 * typo than an intention.
 */
export async function POST(req: Request) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true, role: true },
  })
  if (!user || (user.role !== 'ADMIN' && user.role !== 'SUPER_ADMIN')) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid rate' }, { status: 400 })

  const created = await prisma.$transaction(async (tx) => {
    await tx.platformFeeSetting.updateMany({
      where: { retiredAt: null },
      data: { retiredAt: new Date() },
    })
    return tx.platformFeeSetting.create({
      data: {
        feeBps: parsed.data.feeBps,
        effectiveFrom: new Date(),
        changedByUserId: user.id,
        note: parsed.data.note ?? null,
      },
    })
  })

  return NextResponse.json(created, { status: 201 })
}
```

- [ ] **Step 3: Admin page**

Create `src/app/admin/platform-fee/page.tsx`:

```tsx
import { prisma } from '@/lib/prisma'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { format } from 'date-fns'

export const metadata = { title: 'Platform Fee | MyVow Admin' }
export const dynamic = 'force-dynamic'

export default async function PlatformFeePage() {
  const history = await prisma.platformFeeSetting.findMany({
    orderBy: { effectiveFrom: 'desc' },
    take: 20,
  })
  const current = history.find((h) => h.retiredAt === null)

  return (
    <div className="p-6">
      <h1 className="font-serif text-2xl">Platform fee</h1>
      <p className="mt-2 max-w-2xl text-sm text-slate-600">
        The platform&rsquo;s share of each booking. Changing it inserts a new version rather
        than editing the current one, and the rate in force at booking is frozen onto every
        escrow row &mdash; so a change here never rewrites what a past booking charged.
      </p>

      <Card className="mt-6 max-w-md">
        <CardHeader>
          <CardTitle>Current rate</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-3xl font-semibold">
            {current ? (current.feeBps / 100).toFixed(2) : '—'}%
          </p>
          {current && (
            <p className="mt-1 text-xs text-slate-500">
              In force since {format(current.effectiveFrom, 'd MMM yyyy')}
            </p>
          )}
        </CardContent>
      </Card>

      <h2 className="mt-8 font-serif text-lg">History</h2>
      <table className="mt-3 w-full max-w-2xl text-sm">
        <thead>
          <tr className="border-b text-left text-xs uppercase text-slate-500">
            <th className="py-2">Rate</th>
            <th>From</th>
            <th>Retired</th>
            <th>Note</th>
          </tr>
        </thead>
        <tbody>
          {history.map((row) => (
            <tr key={row.id} className="border-b">
              <td className="py-2">{(row.feeBps / 100).toFixed(2)}%</td>
              <td>{format(row.effectiveFrom, 'd MMM yyyy')}</td>
              <td>{row.retiredAt ? format(row.retiredAt, 'd MMM yyyy') : '—'}</td>
              <td className="text-slate-600">{row.note ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
```

- [ ] **Step 4: Verify**

```bash
npx tsc --noEmit
npm test
```

Then load `/admin/platform-fee` in the browser and confirm it shows 17.00% seeded by the migration, with no console errors.

Confirm the admin route rejects a non-admin:

```bash
curl -s -o /dev/null -w '%{http_code}\n' -X POST http://localhost:3000/api/admin/platform-fee \
  -H 'Content-Type: application/json' -d '{"feeBps":100}'
```

Expected: `401`.

- [ ] **Step 5: Commit**

```bash
git add src/app/api/counselor/services src/app/api/admin/platform-fee src/app/admin/platform-fee
git commit -m "Add scope agreement publishing and the admin fee page"
```

---

# Phase 2 — Dispute resolution

### Task 8: Dispute schema and claim rules

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/<timestamp>_add_dispute_resolution/migration.sql`
- Create: `src/lib/escrow/claims.ts`
- Test: `__tests__/escrow-claims.test.ts`

**Interfaces:**
- Consumes: `EscrowStatusName` from `@/lib/escrow/state`.
- Produces:
  - `type ClaimTypeName = 'SCOPE_FAILURE' | 'QUALITY_SHORTFALL' | 'MISREPRESENTATION'`
  - `assertClaimBounds(claimType: ClaimTypeName, requestedRefundBps: number): void`
  - `canFileClaim(escrow: { status: EscrowStatusName; autoReleaseAt: Date | null }, now: Date): boolean`
  - `COUNSELOR_REPLY_HOURS: 48`

- [ ] **Step 1: Write the failing test**

Create `__tests__/escrow-claims.test.ts`:

```ts
import { assertClaimBounds, canFileClaim, type ClaimTypeName } from '@/lib/escrow/claims'

describe('assertClaimBounds', () => {
  it('accepts a quality shortfall inside 1..7000 bps', () => {
    for (const bps of [1, 3500, 7000]) {
      expect(() => assertClaimBounds('QUALITY_SHORTFALL', bps)).not.toThrow()
    }
  })

  it('rejects a quality shortfall of zero or above 70%', () => {
    expect(() => assertClaimBounds('QUALITY_SHORTFALL', 0)).toThrow()
    expect(() => assertClaimBounds('QUALITY_SHORTFALL', 7001)).toThrow()
    expect(() => assertClaimBounds('QUALITY_SHORTFALL', 10000)).toThrow()
  })

  // A counselor who took work they could not deliver owes the whole fee back.
  it('allows a scope failure up to 100%', () => {
    expect(() => assertClaimBounds('SCOPE_FAILURE', 10000)).not.toThrow()
  })

  it('requires misrepresentation to be exactly 100%', () => {
    expect(() => assertClaimBounds('MISREPRESENTATION', 10000)).not.toThrow()
    expect(() => assertClaimBounds('MISREPRESENTATION', 5000)).toThrow()
  })

  it('rejects a rate outside 0..10000 for every type', () => {
    for (const t of ['SCOPE_FAILURE', 'QUALITY_SHORTFALL', 'MISREPRESENTATION'] as ClaimTypeName[]) {
      expect(() => assertClaimBounds(t, -1)).toThrow()
      expect(() => assertClaimBounds(t, 10001)).toThrow()
    }
  })
})

describe('canFileClaim', () => {
  const now = new Date('2026-09-01T12:00:00Z')

  it('allows a claim while held and inside the window', () => {
    expect(canFileClaim({ status: 'HELD', autoReleaseAt: new Date('2026-09-01T13:00:00Z') }, now))
      .toBe(true)
  })

  // The whole point of "payment is finalized on release".
  it('refuses a claim once released', () => {
    expect(canFileClaim({ status: 'RELEASED', autoReleaseAt: null }, now)).toBe(false)
  })

  it('refuses a claim after the window has elapsed', () => {
    expect(canFileClaim({ status: 'HELD', autoReleaseAt: new Date('2026-09-01T11:00:00Z') }, now))
      .toBe(false)
  })

  it('refuses a second claim while one is open', () => {
    expect(canFileClaim({ status: 'DISPUTED', autoReleaseAt: null }, now)).toBe(false)
  })

  it('refuses a claim before the counselor has marked delivery', () => {
    expect(canFileClaim({ status: 'HELD', autoReleaseAt: null }, now)).toBe(false)
  })
})
```

- [ ] **Step 2: Run and verify it fails**

Run: `npx jest __tests__/escrow-claims.test.ts`
Expected: FAIL — `Cannot find module '@/lib/escrow/claims'`

- [ ] **Step 3: Write the rules module**

Create `src/lib/escrow/claims.ts`:

```ts
import type { EscrowStatusName } from '@/lib/escrow/state'

/**
 * Dispute claim rules. Pure, so every bound is directly testable.
 *
 * Three types rather than one slider, because the cases are genuinely
 * different: a counselor who accepted work outside what they could deliver
 * owes the whole fee back, whereas delivery that fell short of an agreed scope
 * is a partial matter for the client to quantify.
 */
export type ClaimTypeName = 'SCOPE_FAILURE' | 'QUALITY_SHORTFALL' | 'MISREPRESENTATION'

/** How long a counselor has to reply before triage proceeds without them. */
export const COUNSELOR_REPLY_HOURS = 48

const MAX_BPS = 10_000
/** Quality shortfalls are capped at 70%: some value was delivered. */
const QUALITY_SHORTFALL_MAX_BPS = 7_000

export function assertClaimBounds(claimType: ClaimTypeName, requestedRefundBps: number): void {
  if (!Number.isInteger(requestedRefundBps) || requestedRefundBps < 0 || requestedRefundBps > MAX_BPS) {
    throw new Error(`requestedRefundBps must be an integer between 0 and ${MAX_BPS}`)
  }

  if (claimType === 'QUALITY_SHORTFALL') {
    if (requestedRefundBps < 1 || requestedRefundBps > QUALITY_SHORTFALL_MAX_BPS) {
      throw new Error(
        `A quality shortfall claim must be between 1 and ${QUALITY_SHORTFALL_MAX_BPS} bps`
      )
    }
    return
  }

  if (claimType === 'MISREPRESENTATION' && requestedRefundBps !== MAX_BPS) {
    // The platform garbled the brief, so the client did not get what they
    // asked for at all. There is no partial version of that.
    throw new Error('A misrepresentation claim is always a full refund')
  }
}

/**
 * Whether a claim may be filed.
 *
 * Only while the escrow is HELD, only after the counselor has claimed
 * delivery, and only inside the client's window. Once released the payment is
 * final on the platform -- the remaining remedy is a chargeback, which is
 * outside platform control.
 */
export function canFileClaim(
  escrow: { status: EscrowStatusName; autoReleaseAt: Date | null },
  now: Date
): boolean {
  if (escrow.status !== 'HELD') return false
  if (!escrow.autoReleaseAt) return false
  return escrow.autoReleaseAt > now
}
```

- [ ] **Step 4: Run and verify it passes**

Run: `npx jest __tests__/escrow-claims.test.ts`
Expected: PASS.

- [ ] **Step 5: Add the schema**

Append to `prisma/schema.prisma`:

```prisma
enum DisputeClaimType {
  SCOPE_FAILURE
  QUALITY_SHORTFALL
  MISREPRESENTATION
}

enum DisputeStatus {
  AWAITING_COUNSELOR
  AWAITING_REVIEW
  RESOLVED
  WITHDRAWN
}

/// A client's claim against one booking.
///
/// Statements are encrypted: a client explaining why counseling fell short
/// will describe the counseling, so these columns hold the same class of
/// material as CounselingMessage.
model DisputeClaim {
  id       String            @id @default(uuid()) @db.Uuid
  /// One open claim per booking.
  escrowId String            @unique @db.Uuid
  escrow   EscrowTransaction @relation(fields: [escrowId], references: [id], onDelete: Restrict)

  claimType          DisputeClaimType
  requestedRefundBps Int

  encryptedClientStatement Bytes
  encryptedCounselorReply  Bytes?
  counselorRepliedAt       DateTime? @db.Timestamptz(6)
  counselorReplyDueAt      DateTime  @db.Timestamptz(6)
  keyVersion               Int       @default(1)

  status DisputeStatus @default(AWAITING_COUNSELOR)

  /// A real user id, deliberately. Accountability for a money decision has to
  /// name a person; this is the one place the subject decoupling correctly
  /// does not apply.
  resolvedByUserId       String?
  resolutionRefundBps    Int?
  encryptedResolutionNote Bytes?
  resolvedAt             DateTime? @db.Timestamptz(6)

  /// Set when a full scope-failure refund entitles the client to a rematch.
  rematchOffered Boolean @default(false)

  triage DisputeTriage?

  createdAt DateTime @default(now()) @db.Timestamptz(6)
  updatedAt DateTime @updatedAt @db.Timestamptz(6)

  @@index([status, createdAt])
  @@map("dispute_claims")
}

/// The AI's structured brief on a claim.
///
/// Immutable, and records the model version and a hash of exactly what it was
/// shown, so a challenged decision can be reconstructed. Contains no refund
/// figure by design: a suggested number anchors reviewers hard enough that
/// "human finalises" becomes rubber-stamping, and it would let a model change
/// silently shift outcomes across counselors' incomes.
model DisputeTriage {
  id      String       @id @default(uuid()) @db.Uuid
  claimId String       @unique @db.Uuid
  claim   DisputeClaim @relation(fields: [claimId], references: [id], onDelete: Cascade)

  modelVersion String @db.VarChar(60)
  /// SHA-256 of the exact payload sent to the model.
  inputHash    String @db.VarChar(64)

  encryptedBrief Bytes
  keyVersion     Int   @default(1)

  createdAt DateTime @default(now()) @db.Timestamptz(6)

  @@map("dispute_triage")
}

/// Platform-funded goodwill, structurally separate from escrow.
///
/// Paying a counselor out of another client's held money would be exactly the
/// custody problem the escrow design avoids, so this can never draw on an
/// escrow row.
model PlatformGoodwillPayment {
  id          String    @id @default(uuid()) @db.Uuid
  counselorId String    @db.Uuid
  counselor   Counselor @relation(fields: [counselorId], references: [id], onDelete: Restrict)

  amountCents Int
  currency    String @db.VarChar(3)
  reason      String @db.VarChar(300)

  disputeClaimId String? @db.Uuid

  approvedByUserId String
  approvedAt       DateTime @default(now()) @db.Timestamptz(6)

  gatewayTransferRef String? @db.VarChar(100)

  @@index([counselorId, approvedAt])
  @@map("platform_goodwill_payments")
}
```

Add to `EscrowTransaction`: `disputeClaim DisputeClaim?`
Add to `Counselor`: `goodwillPayments PlatformGoodwillPayment[]`

- [ ] **Step 6: Migrate and verify**

Follow `docs/schema-changes.md` to generate `prisma/migrations/20260902010000_add_dispute_resolution/migration.sql`, then:

```bash
npx prisma migrate deploy
npx prisma generate
npm run db:check
npm test
```

Expected: applies cleanly, no drift, all tests pass.

- [ ] **Step 7: Commit**

```bash
git add prisma/schema.prisma prisma/migrations src/lib/escrow/claims.ts __tests__/escrow-claims.test.ts
git commit -m "Add dispute claim rules and schema"
```

---

### Task 9: AI triage

**Files:**
- Create: `src/lib/escrow/triage.ts`
- Test: `__tests__/escrow-triage.test.ts`

**Interfaces:**
- Consumes: `ClaimTypeName` from `@/lib/escrow/claims`; `openai` from `@ai-sdk/openai`; `encryptToBytes` from `@/lib/encryption`.
- Produces:
  - `interface TriageInput { claimType: ClaimTypeName; requestedRefundBps: number; serviceTitle: string; serviceDescription: string; scopeIncluded: string | null; scopeExclusions: string | null; clientStatement: string; counselorReply: string | null; bookedAt: string; counselorCompletedAt: string | null; claimFiledAt: string; counselorPriorClaims: number; counselorPriorUpheld: number }`
  - `buildTriagePayload(input: TriageInput): { payload: string; inputHash: string }`
  - `TRIAGE_MODEL_VERSION: string`
  - `runTriage(input: TriageInput): Promise<{ brief: object; inputHash: string; modelVersion: string }>`

- [ ] **Step 1: Write the failing test**

Create `__tests__/escrow-triage.test.ts`:

```ts
import { buildTriagePayload, type TriageInput } from '@/lib/escrow/triage'

const input: TriageInput = {
  claimType: 'QUALITY_SHORTFALL',
  requestedRefundBps: 3000,
  serviceTitle: 'Four-session marriage intensive',
  serviceDescription: 'Four 60-minute sessions over four weeks.',
  scopeIncluded: 'Four 60-minute video sessions and a written plan.',
  scopeExclusions: 'No legal or financial advice. No emergency cover.',
  clientStatement: 'Only two sessions happened and I never received the written plan.',
  counselorReply: 'The client cancelled two sessions at short notice.',
  bookedAt: '2026-08-01T10:00:00Z',
  counselorCompletedAt: '2026-08-29T10:00:00Z',
  claimFiledAt: '2026-08-30T10:00:00Z',
  counselorPriorClaims: 3,
  counselorPriorUpheld: 1,
}

describe('buildTriagePayload', () => {
  it('is deterministic, so the hash proves what the model saw', () => {
    expect(buildTriagePayload(input).inputHash).toBe(buildTriagePayload(input).inputHash)
  })

  it('produces a 64-character hex hash', () => {
    expect(buildTriagePayload(input).inputHash).toMatch(/^[0-9a-f]{64}$/)
  })

  it('changes the hash when any input changes', () => {
    const other = buildTriagePayload({ ...input, requestedRefundBps: 3001 })
    expect(other.inputHash).not.toBe(buildTriagePayload(input).inputHash)
  })

  it('includes the scope agreement, which is what the claim is judged against', () => {
    expect(buildTriagePayload(input).payload).toContain('written plan')
  })

  it('records the counselor dispute history', () => {
    const { payload } = buildTriagePayload(input)
    expect(payload).toContain('3')
    expect(payload).toContain('1')
  })

  // The regression test that guards the design's most important boundary.
  // The dispute is about service delivery. The counseling transcript is PHI in
  // the clinical lane, and sending it to an automated adjudicator would breach
  // the disclosure the client acknowledged 72 hours earlier.
  it('REGRESSION: carries no field that could hold counseling content', () => {
    const { payload } = buildTriagePayload(input)
    const parsed = JSON.parse(payload)
    const keys = JSON.stringify(Object.keys(parsed)).toLowerCase()
    for (const forbidden of ['message', 'transcript', 'session_content', 'counselingmessage']) {
      expect(keys).not.toContain(forbidden)
    }
  })

  it('tolerates a counselor who never replied', () => {
    const { payload } = buildTriagePayload({ ...input, counselorReply: null })
    expect(payload).toContain('null')
  })
})
```

- [ ] **Step 2: Run and verify it fails**

Run: `npx jest __tests__/escrow-triage.test.ts`
Expected: FAIL — `Cannot find module '@/lib/escrow/triage'`

- [ ] **Step 3: Write the implementation**

Create `src/lib/escrow/triage.ts`:

```ts
import crypto from 'crypto'
import { generateObject } from 'ai'
import { openai } from '@ai-sdk/openai'
import { z } from 'zod'
import type { ClaimTypeName } from '@/lib/escrow/claims'

/**
 * AI triage for a dispute claim.
 *
 * Two constraints define this module.
 *
 * It never sees counseling content. The dispute is about service delivery; the
 * session transcript is PHI in the clinical lane and sensitive in the pastoral
 * one, and sending it to an automated adjudicator would breach the disclosure
 * the client acknowledged 72 hours earlier. TriageInput has no field that
 * could carry it, and a regression test asserts that.
 *
 * It never proposes a refund figure. A suggested number anchors reviewers hard
 * enough that "a human finalises every refund" becomes rubber-stamping in
 * practice, and it would let a model change silently shift outcomes across
 * counselors' incomes.
 */

export const TRIAGE_MODEL_VERSION = 'gpt-4o/dispute-triage-v1'

export interface TriageInput {
  claimType: ClaimTypeName
  requestedRefundBps: number
  serviceTitle: string
  serviceDescription: string
  scopeIncluded: string | null
  scopeExclusions: string | null
  clientStatement: string
  counselorReply: string | null
  bookedAt: string
  counselorCompletedAt: string | null
  claimFiledAt: string
  counselorPriorClaims: number
  counselorPriorUpheld: number
}

/**
 * Serialises the input deterministically and hashes it, so a challenged
 * decision can be shown exactly what the model was given.
 */
export function buildTriagePayload(input: TriageInput): { payload: string; inputHash: string } {
  // Explicit key order: JSON.stringify over an object literal is
  // insertion-ordered, and the hash must not move because a field was added
  // in a different place.
  const ordered = {
    claimType: input.claimType,
    requestedRefundBps: input.requestedRefundBps,
    serviceTitle: input.serviceTitle,
    serviceDescription: input.serviceDescription,
    scopeIncluded: input.scopeIncluded,
    scopeExclusions: input.scopeExclusions,
    clientStatement: input.clientStatement,
    counselorReply: input.counselorReply,
    bookedAt: input.bookedAt,
    counselorCompletedAt: input.counselorCompletedAt,
    claimFiledAt: input.claimFiledAt,
    counselorPriorClaims: input.counselorPriorClaims,
    counselorPriorUpheld: input.counselorPriorUpheld,
  }
  const payload = JSON.stringify(ordered)
  return { payload, inputHash: crypto.createHash('sha256').update(payload, 'utf8').digest('hex') }
}

/** The brief a human reviewer reads. Deliberately contains no amount. */
const briefSchema = z.object({
  what_was_promised: z.string(),
  what_the_client_says_happened: z.string(),
  what_the_counselor_says: z.string(),
  points_of_agreement: z.array(z.string()),
  points_of_conflict: z.array(z.string()),
  evidence_gaps: z.array(z.string()).describe('What a reviewer would need to decide, but does not have'),
  scope_reference: z.string().describe('Which part of the agreed scope this turns on, or that none was written'),
  pattern_note: z.string().describe("Whether this counselor's dispute history is notable, stated factually"),
})

export async function runTriage(
  input: TriageInput
): Promise<{ brief: object; inputHash: string; modelVersion: string }> {
  const { payload, inputHash } = buildTriagePayload(input)

  const { object } = await generateObject({
    model: openai('gpt-4o'),
    schema: briefSchema,
    temperature: 0.2,
    messages: [
      {
        role: 'system',
        content: `You prepare briefs on marketplace service disputes for a human reviewer.

Organise the material. Do NOT decide anything and do NOT suggest a refund
amount or percentage — a human makes that decision, and a number from you
would anchor them.

Judge only against the written scope agreement where one exists. If none
exists, say so plainly in scope_reference: that absence is itself the most
important thing for the reviewer to know.

Be even-handed. The counselor's income and the client's money are both at
stake. State the dispute history as a fact, not as a verdict.`,
      },
      { role: 'user', content: payload },
    ],
  })

  return { brief: object, inputHash, modelVersion: TRIAGE_MODEL_VERSION }
}
```

- [ ] **Step 4: Run and verify it passes**

Run: `npx jest __tests__/escrow-triage.test.ts && npx tsc --noEmit`
Expected: PASS, no type errors.

- [ ] **Step 5: Commit**

```bash
git add src/lib/escrow/triage.ts __tests__/escrow-triage.test.ts
git commit -m "Add AI dispute triage that never sees counseling content"
```

---

### Task 10: Claim, reply and resolution routes plus the back-office console

**Files:**
- Create: `src/app/api/counseling/booking/[escrowId]/dispute/route.ts`
- Create: `src/app/api/counselor/disputes/[claimId]/reply/route.ts`
- Create: `src/app/api/admin/disputes/[claimId]/resolve/route.ts`
- Create: `src/app/admin/disputes/page.tsx`

**Interfaces:**
- Consumes: `assertClaimBounds`, `canFileClaim`, `COUNSELOR_REPLY_HOURS` from `@/lib/escrow/claims`; `runTriage` from `@/lib/escrow/triage`; `transitionEscrow`, `refundEscrow`, `releaseEscrow` from `@/lib/escrow/ledger`; `encryptToBytes`, `decryptFromBytes` from `@/lib/encryption`.
- Produces: three routes plus the admin queue page.

- [ ] **Step 1: Claim filing route**

Create `src/app/api/counseling/booking/[escrowId]/dispute/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { assertClaimBounds, canFileClaim, COUNSELOR_REPLY_HOURS } from '@/lib/escrow/claims'
import { transitionEscrow } from '@/lib/escrow/ledger'
import { encryptToBytes, PHI_KEY_VERSION } from '@/lib/encryption'
import type { EscrowStatusName } from '@/lib/escrow/state'

const bodySchema = z.object({
  claimType: z.enum(['SCOPE_FAILURE', 'QUALITY_SHORTFALL', 'MISREPRESENTATION']),
  requestedRefundBps: z.number().int(),
  statement: z.string().min(20).max(4000),
})

export async function POST(
  req: Request,
  { params }: { params: Promise<{ escrowId: string }> }
) {
  const { escrowId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Tell us how much you are asking for and why, in at least a couple of sentences.' },
      { status: 400 }
    )
  }

  const escrow = await prisma.escrowTransaction.findUnique({
    where: { id: escrowId },
    select: { id: true, status: true, subjectId: true, autoReleaseAt: true },
  })
  if (!escrow) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { subjectId: true },
  })
  if (user?.subjectId !== escrow.subjectId) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  if (!canFileClaim(
    { status: escrow.status as EscrowStatusName, autoReleaseAt: escrow.autoReleaseAt },
    new Date()
  )) {
    return NextResponse.json(
      { error: 'This booking is outside the window for raising a concern.' },
      { status: 409 }
    )
  }

  try {
    assertClaimBounds(parsed.data.claimType, parsed.data.requestedRefundBps)
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Invalid amount' },
      { status: 400 }
    )
  }

  await prisma.disputeClaim.create({
    data: {
      escrowId,
      claimType: parsed.data.claimType,
      requestedRefundBps: parsed.data.requestedRefundBps,
      encryptedClientStatement: encryptToBytes(parsed.data.statement),
      keyVersion: PHI_KEY_VERSION,
      counselorReplyDueAt: new Date(Date.now() + COUNSELOR_REPLY_HOURS * 3600_000),
    },
  })

  // Freezes auto-release. Without this a claim filed at hour 71 would be
  // overtaken by the window and the money gone before anyone read it.
  await transitionEscrow({
    escrowId,
    to: 'DISPUTED',
    action: 'CLIENT_DISPUTE',
    actorClass: 'CLIENT',
    data: { autoReleaseAt: null },
  })

  return NextResponse.json({ ok: true }, { status: 201 })
}
```

- [ ] **Step 2: Counselor reply route**

Create `src/app/api/counselor/disputes/[claimId]/reply/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { encryptToBytes, PHI_KEY_VERSION } from '@/lib/encryption'

const bodySchema = z.object({ reply: z.string().min(20).max(4000) })

/**
 * The counselor's answer to a claim.
 *
 * Their income is at stake, so they get to respond before anything is
 * summarised or decided. If the window elapses without a reply, triage
 * proceeds and records the absence.
 */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ claimId: string }> }
) {
  const { claimId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })

  const claim = await prisma.disputeClaim.findUnique({
    where: { id: claimId },
    select: {
      id: true,
      status: true,
      escrow: { select: { counselor: { select: { userId: true } } } },
    },
  })
  if (!claim) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true },
  })
  if (user?.id !== claim.escrow.counselor.userId) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }
  if (claim.status !== 'AWAITING_COUNSELOR') {
    return NextResponse.json({ error: 'This claim is no longer open for reply.' }, { status: 409 })
  }

  await prisma.disputeClaim.update({
    where: { id: claimId },
    data: {
      encryptedCounselorReply: encryptToBytes(parsed.data.reply),
      keyVersion: PHI_KEY_VERSION,
      counselorRepliedAt: new Date(),
      status: 'AWAITING_REVIEW',
    },
  })

  return NextResponse.json({ ok: true })
}
```

- [ ] **Step 3: Admin resolution route**

Create `src/app/api/admin/disputes/[claimId]/resolve/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { refundEscrow, releaseEscrow } from '@/lib/escrow/ledger'
import { stripeGateway } from '@/lib/escrow/stripe-gateway'
import { encryptToBytes, PHI_KEY_VERSION } from '@/lib/encryption'

const bodySchema = z.object({
  resolutionRefundBps: z.number().int().min(0).max(10000),
  note: z.string().min(10).max(2000),
  offerRematch: z.boolean().optional(),
})

/**
 * A named human finalises the refund. There is no code path that moves money
 * on the AI's say-so.
 */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ claimId: string }> }
) {
  const { claimId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true, role: true },
  })
  if (!user || (user.role !== 'ADMIN' && user.role !== 'SUPER_ADMIN')) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'A decision needs an amount and a reason.' }, { status: 400 })
  }

  const claim = await prisma.disputeClaim.findUnique({
    where: { id: claimId },
    select: { id: true, escrowId: true, status: true, claimType: true },
  })
  if (!claim) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (claim.status === 'RESOLVED') {
    return NextResponse.json({ error: 'Already resolved' }, { status: 409 })
  }

  try {
    if (parsed.data.resolutionRefundBps === 0) {
      await releaseEscrow({
        escrowId: claim.escrowId,
        action: 'DISPUTE_RESOLVED_NO_REFUND',
        actorClass: 'ADMIN',
        gateway: stripeGateway,
      })
    } else {
      await refundEscrow({
        escrowId: claim.escrowId,
        refundBps: parsed.data.resolutionRefundBps,
        action:
          parsed.data.resolutionRefundBps >= 10000
            ? 'DISPUTE_RESOLVED_FULL'
            : 'DISPUTE_RESOLVED_PARTIAL',
        actorClass: 'ADMIN',
        gateway: stripeGateway,
      })
    }

    await prisma.disputeClaim.update({
      where: { id: claimId },
      data: {
        status: 'RESOLVED',
        resolvedByUserId: user.id,
        resolutionRefundBps: parsed.data.resolutionRefundBps,
        encryptedResolutionNote: encryptToBytes(parsed.data.note),
        keyVersion: PHI_KEY_VERSION,
        resolvedAt: new Date(),
        rematchOffered:
          parsed.data.offerRematch ??
          (claim.claimType === 'SCOPE_FAILURE' && parsed.data.resolutionRefundBps >= 10000),
      },
    })

    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('[dispute] resolution failed', err)
    return NextResponse.json({ error: 'Could not apply this decision.' }, { status: 500 })
  }
}
```

- [ ] **Step 4: Back-office queue**

Create `src/app/admin/disputes/page.tsx`:

```tsx
import { prisma } from '@/lib/prisma'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { format } from 'date-fns'
import { decryptFromBytes } from '@/lib/encryption'

export const metadata = { title: 'Disputes | MyVow Admin' }
export const dynamic = 'force-dynamic'

function open(sealed: Uint8Array | null): string {
  if (!sealed) return '—'
  try {
    return decryptFromBytes(Buffer.from(sealed))
  } catch {
    return '(could not decrypt)'
  }
}

export default async function DisputesPage() {
  const claims = await prisma.disputeClaim.findMany({
    where: { status: { in: ['AWAITING_COUNSELOR', 'AWAITING_REVIEW'] } },
    orderBy: { createdAt: 'asc' },
    include: {
      triage: true,
      escrow: {
        select: {
          grossAmountSourceCents: true,
          sourceCurrency: true,
          scopeContentHash: true,
          counselor: { select: { firstName: true, lastName: true, providerType: true } },
        },
      },
    },
  })

  return (
    <div className="p-6">
      <h1 className="font-serif text-2xl">Disputes</h1>
      <p className="mt-2 max-w-3xl text-sm text-slate-600">
        Every refund is decided here by a person. The AI brief organises the material and
        deliberately proposes no figure.
      </p>

      {claims.length === 0 && <p className="mt-6 text-sm text-slate-500">Nothing awaiting review.</p>}

      <div className="mt-6 space-y-4">
        {claims.map((claim) => (
          <Card key={claim.id}>
            <CardHeader>
              <CardTitle className="text-base">
                {claim.claimType.replace(/_/g, ' ').toLowerCase()} &mdash;{' '}
                {(claim.requestedRefundBps / 100).toFixed(0)}% requested on{' '}
                {claim.escrow.sourceCurrency}{' '}
                {(claim.escrow.grossAmountSourceCents / 100).toFixed(2)}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <p className="text-xs text-slate-500">
                {claim.escrow.counselor.firstName} {claim.escrow.counselor.lastName} &middot;{' '}
                {claim.escrow.counselor.providerType.replace(/_/g, ' ').toLowerCase()} &middot; filed{' '}
                {format(claim.createdAt, 'd MMM yyyy, HH:mm')}
                {!claim.escrow.scopeContentHash && (
                  <span className="ml-2 font-medium text-amber-700">
                    no scope agreement was in force
                  </span>
                )}
              </p>
              <div>
                <p className="font-medium">Client</p>
                <p className="text-slate-700">{open(claim.encryptedClientStatement)}</p>
              </div>
              <div>
                <p className="font-medium">Counselor</p>
                <p className="text-slate-700">
                  {claim.counselorRepliedAt
                    ? open(claim.encryptedCounselorReply)
                    : `No reply yet (due ${format(claim.counselorReplyDueAt, 'd MMM, HH:mm')})`}
                </p>
              </div>
              {claim.triage && (
                <div>
                  <p className="font-medium">AI brief</p>
                  <pre className="mt-1 overflow-x-auto rounded bg-slate-50 p-3 text-xs">
                    {open(claim.triage.encryptedBrief)}
                  </pre>
                  <p className="mt-1 text-xs text-slate-400">
                    {claim.triage.modelVersion} &middot; input {claim.triage.inputHash.slice(0, 12)}…
                  </p>
                </div>
              )}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  )
}
```

- [ ] **Step 5: Verify**

```bash
npx tsc --noEmit
npm test
npm run db:check
```

Then confirm the routes are closed to the wrong parties:

```bash
curl -s -o /dev/null -w '%{http_code}\n' -X POST \
  http://localhost:3000/api/admin/disputes/00000000-0000-0000-0000-000000000000/resolve \
  -H 'Content-Type: application/json' -d '{"resolutionRefundBps":10000,"note":"testing"}'
```

Expected: `401`.

Load `/admin/disputes` and confirm it renders with an empty queue and no console errors.

- [ ] **Step 6: Commit**

```bash
git add src/app/api/counseling/booking src/app/api/counselor/disputes src/app/api/admin/disputes src/app/admin/disputes
git commit -m "Add dispute filing, counselor reply and human resolution"
```

---

### Task 11: Goodwill payments and counselor standards

Two spec requirements with no home yet: the `MISREPRESENTATION` payment to the counselor, and the surface that makes "counselors must maintain a high standard" actionable.

**Files:**
- Create: `src/app/api/admin/goodwill/route.ts`
- Create: `src/app/admin/counselor-standards/page.tsx`

**Interfaces:**
- Consumes: `stripeGateway` from `@/lib/escrow/stripe-gateway`.
- Produces: `POST /api/admin/goodwill`.

- [ ] **Step 1: Goodwill payment route**

Create `src/app/api/admin/goodwill/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { stripeGateway } from '@/lib/escrow/stripe-gateway'

const bodySchema = z.object({
  counselorId: z.string().uuid(),
  disputeClaimId: z.string().uuid().optional(),
  hours: z.number().min(0.5).max(4).default(1),
  reason: z.string().min(20).max(300),
})

/**
 * Pays a counselor for time lost to a platform failure -- the
 * MISREPRESENTATION case, where MyVow garbled the client's brief.
 *
 * Platform-funded and structurally separate from escrow: paying a counselor
 * out of another client's held money would be exactly the custody problem the
 * escrow design avoids. Admin-only and always attributed to a named approver,
 * because it is a discretionary payment out of company funds.
 */
export async function POST(req: Request) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true, role: true },
  })
  if (!user || (user.role !== 'ADMIN' && user.role !== 'SUPER_ADMIN')) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'A goodwill payment needs a reason.' }, { status: 400 })
  }

  const counselor = await prisma.counselor.findUnique({
    where: { id: parsed.data.counselorId },
    select: { id: true, hourlyRateCents: true, stripeConnectAccountId: true },
  })
  if (!counselor) return NextResponse.json({ error: 'Unknown counselor' }, { status: 404 })
  if (!counselor.stripeConnectAccountId) {
    return NextResponse.json({ error: 'Counselor has no connected account' }, { status: 409 })
  }

  const amountCents = Math.round(counselor.hourlyRateCents * parsed.data.hours)

  try {
    const { transferRef } = await stripeGateway.transferToCounselor({
      connectAccountId: counselor.stripeConnectAccountId,
      amountCents,
      currency: 'USD',
      escrowId: `goodwill-${parsed.data.disputeClaimId ?? counselor.id}-${Date.now()}`,
    })

    const payment = await prisma.platformGoodwillPayment.create({
      data: {
        counselorId: counselor.id,
        amountCents,
        currency: 'USD',
        reason: parsed.data.reason,
        disputeClaimId: parsed.data.disputeClaimId ?? null,
        approvedByUserId: user.id,
        gatewayTransferRef: transferRef,
      },
    })
    return NextResponse.json(payment, { status: 201 })
  } catch (err) {
    console.error('[goodwill] payment failed', err)
    return NextResponse.json({ error: 'Could not send this payment.' }, { status: 500 })
  }
}
```

- [ ] **Step 2: Counselor standards page**

Create `src/app/admin/counselor-standards/page.tsx`:

```tsx
import { prisma } from '@/lib/prisma'

export const metadata = { title: 'Counselor Standards | MyVow Admin' }
export const dynamic = 'force-dynamic'

/** Below this many bookings, a rate is noise rather than signal. */
const MIN_BOOKINGS_FOR_SIGNAL = 5
/** Upheld-dispute rate at or above this is surfaced for review. */
const REVIEW_THRESHOLD = 0.2

export default async function CounselorStandardsPage() {
  const counselors = await prisma.counselor.findMany({
    where: { isApproved: true },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      providerType: true,
      escrows: {
        select: {
          disputeClaim: { select: { resolutionRefundBps: true } },
        },
      },
    },
  })

  const rows = counselors
    .map((c) => {
      const total = c.escrows.length
      const disputed = c.escrows.filter((e) => e.disputeClaim).length
      const upheld = c.escrows.filter(
        (e) => (e.disputeClaim?.resolutionRefundBps ?? 0) > 0
      ).length
      const upheldRate = total ? upheld / total : 0
      return {
        id: c.id,
        name: `${c.firstName} ${c.lastName}`,
        providerType: c.providerType,
        total,
        disputed,
        upheld,
        upheldRate,
        needsReview: total >= MIN_BOOKINGS_FOR_SIGNAL && upheldRate >= REVIEW_THRESHOLD,
      }
    })
    .sort((a, b) => b.upheldRate - a.upheldRate)

  return (
    <div className="p-6">
      <h1 className="font-serif text-2xl">Counselor standards</h1>
      <p className="mt-2 max-w-3xl text-sm text-slate-600">
        Upheld disputes as a share of bookings. Rates are only meaningful past{' '}
        {MIN_BOOKINGS_FOR_SIGNAL} bookings, so anyone below that is shown but never flagged
        &mdash; a single dispute on a first booking says nothing about a counselor.
      </p>

      <table className="mt-6 w-full max-w-4xl text-sm">
        <thead>
          <tr className="border-b text-left text-xs uppercase text-slate-500">
            <th className="py-2">Counselor</th>
            <th>Lane</th>
            <th>Bookings</th>
            <th>Disputed</th>
            <th>Upheld</th>
            <th>Rate</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className={`border-b ${row.needsReview ? 'bg-amber-50' : ''}`}>
              <td className="py-2">
                {row.name}
                {row.needsReview && (
                  <span className="ml-2 rounded bg-amber-200 px-1.5 py-0.5 text-xs font-medium text-amber-900">
                    review
                  </span>
                )}
              </td>
              <td className="text-slate-600">
                {row.providerType.replace(/_/g, ' ').toLowerCase()}
              </td>
              <td>{row.total}</td>
              <td>{row.disputed}</td>
              <td>{row.upheld}</td>
              <td>{row.total ? `${(row.upheldRate * 100).toFixed(0)}%` : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
```

- [ ] **Step 3: Verify**

```bash
npx tsc --noEmit
npm test
```

Load `/admin/counselor-standards` and confirm it renders with no console errors.

Run: `curl -s -o /dev/null -w '%{http_code}\n' -X POST http://localhost:3000/api/admin/goodwill -H 'Content-Type: application/json' -d '{"counselorId":"00000000-0000-0000-0000-000000000000","reason":"testing the auth gate only"}'`
Expected: `401`

- [ ] **Step 4: Commit**

```bash
git add src/app/api/admin/goodwill src/app/admin/counselor-standards
git commit -m "Add goodwill payments and the counselor standards surface"
```

---

## Verification checklist

Run before opening a pull request:

- [ ] `npm test` — all suites pass, including the two named regression tests: triage carries no counseling content, and auto-release never fires on the client alone
- [ ] `npx tsc --noEmit` — no type errors
- [ ] `npm run db:check` — migration history rebuilds the schema exactly
- [ ] `UPDATE` and `DELETE` on `escrow_audit_trail` both fail
- [ ] `platform_fee_settings` contains one active row at `1700`
- [ ] `/admin/platform-fee` renders 17.00%
- [ ] `/admin/disputes` renders with an empty queue
- [ ] `/api/cron/release-escrow` returns 401 without the bearer secret
- [ ] Booking, dispute, reply and resolve routes all return 401 unauthenticated
- [ ] Fee and refund arithmetic hold across the exhaustive loops in `escrow-money.test.ts`
- [ ] `/admin/counselor-standards` renders
- [ ] `/api/admin/goodwill` returns 401 unauthenticated

**Not verified, and say so:** every Stripe call. This repo has no Stripe credentials, so `stripe-gateway.ts` is exercised only through its interface. Before launch, run a full test-mode booking, both-party completion, and a transfer landing in a test connected account.
