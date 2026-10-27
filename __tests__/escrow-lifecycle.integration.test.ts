/**
 * @jest-environment node
 */

/**
 * The escrow money path, end to end, against a real database.
 *
 * Every other escrow test covers a pure function: splitFee, assertTransition,
 * the claim rules. Those are the decision logic and they are fully pinned. This
 * file covers the layer above them -- the orchestration that reads a row,
 * decides, calls the gateway, and writes back.
 *
 * That distinction matters because every escrow bug found in review so far
 * lived in this layer, not in the arithmetic: a package booked as a single
 * session charging the full package total, a refund issued against a synthetic
 * child reference that would not resolve at the gateway. Pure-function tests
 * cannot see any of that. Only running the sequence can.
 *
 * Two things make this runnable without Stripe or the dev database:
 *   - the gateway is already an injected PaymentGatewayAdapter, so a fake
 *     records calls instead of moving money;
 *   - DATABASE_URL is repointed at myvow_test before the module under test is
 *     imported, because ledger.ts constructs its PrismaClient at import time.
 *
 * Set up the database once with:
 *   npm run test:db:setup
 */
import crypto from 'crypto'
import type { PaymentGatewayAdapter } from '@/lib/escrow/gateway'

const TEST_DB = 'myvow_test'

function testDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set; cannot derive the test database URL.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}

// Must happen before ledger.ts is imported: it calls `new PrismaClient()` at
// module scope, which reads DATABASE_URL once and keeps it.
process.env.DATABASE_URL = testDatabaseUrl()

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaClient } = require('@prisma/client')
const ledger = require('@/lib/escrow/ledger')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

/** Records what it was asked to do rather than doing it. */
function fakeGateway() {
  const calls: { transfers: unknown[]; refunds: unknown[]; checkouts: unknown[] } = {
    transfers: [],
    refunds: [],
    checkouts: [],
  }

  const gateway: PaymentGatewayAdapter = {
    gatewayId: 'STRIPE_CONNECT',
    async createCheckout(req) {
      calls.checkouts.push(req)
      // Unique per call. gatewayPaymentRef is unique in the schema -- a real
      // gateway never reuses a payment reference, and a fake that did would
      // make the second booking in a run fail for the wrong reason.
      return {
        checkoutUrl: 'https://checkout.test/session',
        paymentRef: `pi_test_${crypto.randomUUID()}`,
      }
    },
    async transferToCounselor(req) {
      calls.transfers.push(req)
      return { transferRef: 'tr_test_123' }
    },
    async refundToClient(req) {
      calls.refunds.push(req)
      return { refundRef: 're_test_123' }
    },
    async createOnboardingLink() {
      return { url: 'https://connect.test/onboard' }
    },
    async isPayoutReady() {
      return true
    },
    // Stripe's standard 2.9% + 30 cents on the $100 bookings these tests use.
    // The release tests here are about ordering and races, not the fee; the
    // fee's own rules are pinned in escrow-fee-settlement.integration.test.ts.
    async settledProcessorFee() {
      return {
        status: 'settled' as const,
        feeCents: 320,
        feeCurrency: 'usd',
        chargeAmountCents: 10_000,
        chargeCurrency: 'usd',
        feeRef: 'txn_test',
      }
    },
    async createSubscriptionCheckout() {
      return { checkoutUrl: 'https://checkout.test/sub' }
    },
    async cancelSubscriptionAtPeriodEnd() {
      return { cancelAt: null }
    },
  }

  return { gateway, calls }
}

const SUBJECT_ID = '11111111-1111-4111-8111-111111111111'
let counselorId: string

beforeAll(async () => {
  // Fail loudly rather than silently running against the development database.
  const rows = (await prisma.$queryRawUnsafe('SELECT current_database()')) as {
    current_database: string
  }[]
  const db = rows[0].current_database
  if (db !== TEST_DB) {
    throw new Error(`Refusing to run: connected to "${db}", expected "${TEST_DB}".`)
  }

  // Released money goes into the counselor's wallet (owner decision
  // 2026-10-14), so the counselor needs a MyVow account.
  const user = await prisma.user.create({
    data: { email: `escrow-lifecycle-user-${Date.now()}@test.invalid`, firstName: 'Test', lastName: 'Counselor', role: 'COACH' },
    select: { id: true },
  })
  const counselor = await prisma.counselor.create({
    data: {
      userId: user.id,
      providerType: 'PASTORAL_COACH',
      firstName: 'Test',
      lastName: 'Counselor',
      emailAddress: `escrow-lifecycle-${Date.now()}@test.invalid`,
      hourlyRateCents: 10_000,
      isApproved: true,
      approvedAt: new Date(),
      stripeConnectAccountId: `acct_test_${Date.now()}`,
      payoutsEnabled: true,
    },
    select: { id: true },
  })
  counselorId = counselor.id
})

afterAll(async () => {
  // No cleanup, deliberately.
  //
  // escrow_audit_trail is append-only, enforced by a database trigger, so a
  // teardown that deleted its rows would either fail or -- worse -- mean the
  // guarantee was not real. The test database is disposable instead: every run
  // uses fresh identifiers, and `npm run test:db:reset` recreates it from the
  // migration history when the accumulated rows stop being useful.
  await prisma.$disconnect()
})

/** The wallet credits released for an escrow -- what the counselor was paid. */
async function credits(escrowId: string): Promise<{ amountCents: number }[]> {
  return prisma.shopSellerLedgerEntry.findMany({ where: { sourceRef: `escrow:${escrowId}` }, select: { amountCents: true } })
}

async function book(overrides: Partial<{ grossCents: number; discountCents: number }> = {}) {
  const { gateway, calls } = fakeGateway()
  const { escrowId } = await ledger.createBooking({
    subjectId: SUBJECT_ID,
    counselorId,
    serviceId: null,
    grossCents: overrides.grossCents ?? 10_000,
    discountCents: overrides.discountCents ?? 0,
    discountCodeId: null,
    currency: 'USD',
    clientEmail: 'client@test.invalid',
    successUrl: 'https://myvow.test/ok',
    cancelUrl: 'https://myvow.test/cancel',
    gateway,
  })
  return { escrowId, calls }
}

/**
 * Booking plus the payment webhook, which is what actually funds the escrow.
 *
 * createBooking leaves the row in PENDING_PAYMENT; only the gateway confirming
 * the charge moves it to HELD. Tests about release need a funded escrow, so
 * they go through here.
 */
async function bookAndFund(overrides: Parameters<typeof book>[0] = {}) {
  const booked = await book(overrides)
  await ledger.transitionEscrow({
    escrowId: booked.escrowId,
    to: 'HELD',
    action: 'PAYMENT_CONFIRMED',
    actorClass: 'SYSTEM',
  })
  return booked
}

describe('booking', () => {
  it('creates an escrow that is not yet releasable', async () => {
    const { escrowId, calls } = await book()

    const escrow = await prisma.escrowTransaction.findUnique({ where: { id: escrowId } })
    expect(escrow).not.toBeNull()
    expect(escrow.counselorCompletedAt).toBeNull()
    expect(escrow.clientCompletedAt).toBeNull()
    // Money is authorised at checkout, never transferred at booking time.
    expect(calls.transfers).toHaveLength(0)
    expect(calls.checkouts).toHaveLength(1)
  })

  it('refuses a counselor with no MyVow account to release money into', async () => {
    // A payout (bank) account is no longer needed to be booked (owner
    // decision 2026-10-14); an account for the wallet is.
    const unready = await prisma.counselor.create({
      data: {
        providerType: 'PASTORAL_COACH',
        firstName: 'Not',
        lastName: 'Onboarded',
        emailAddress: `unready-${Date.now()}@test.invalid`,
        hourlyRateCents: 10_000,
        isApproved: true,
        approvedAt: new Date(),
        payoutsEnabled: false,
      },
      select: { id: true },
    })

    const { gateway } = fakeGateway()
    await expect(
      ledger.createBooking({
        subjectId: SUBJECT_ID,
        counselorId: unready.id,
        serviceId: null,
        grossCents: 10_000,
        discountCents: 0,
        discountCodeId: null,
        currency: 'USD',
        clientEmail: 'client@test.invalid',
        successUrl: 'https://myvow.test/ok',
        cancelUrl: 'https://myvow.test/cancel',
        gateway,
      })
    ).rejects.toThrow(/no MyVow account/i)

    await prisma.counselor.delete({ where: { id: unready.id } })
  })
})

describe('release', () => {
  // releaseEscrow is deliberately a low-level primitive: it does NOT check
  // that both parties marked complete. That rule lives in shouldAutoRelease,
  // which every caller consults first -- the complete route, the cron job and
  // the dispute resolver alike.
  //
  // What releaseEscrow itself guarantees is the state machine: an escrow that
  // is not HELD or DISPUTED cannot pay out, whatever the caller asks.
  it('REGRESSION: refuses to pay out an escrow that was never funded', async () => {
    // PENDING_PAYMENT -- booked but the payment webhook never arrived.
    const { escrowId } = await book()

    const { gateway, calls } = fakeGateway()
    await expect(
      ledger.releaseEscrow({
        escrowId,
        action: 'test-release',
        actorClass: 'SYSTEM',
        gateway,
      })
    ).rejects.toThrow(/PENDING_PAYMENT/)

    // The critical assertion: no money moved.
    expect(calls.transfers).toHaveLength(0)
    expect(await credits(escrowId)).toHaveLength(0)
  })

  it('releases the counselor share into their wallet once both sides complete', async () => {
    const { escrowId } = await bookAndFund({ grossCents: 10_000 })
    await ledger.markCounselorComplete(escrowId)
    await ledger.markClientComplete(escrowId)

    const { gateway, calls } = fakeGateway()
    await ledger.releaseEscrow({
      escrowId,
      action: 'test-release',
      actorClass: 'SYSTEM',
      gateway,
    })

    // Never straight to a bank: into the wallet.
    expect(calls.transfers).toHaveLength(0)
    // 17% platform fee on 10000 leaves 8300; Stripe's 320 fee leaves 7980.
    expect(await credits(escrowId)).toEqual([{ amountCents: 7_980 }])

    const escrow = await prisma.escrowTransaction.findUnique({ where: { id: escrowId } })
    expect(escrow.status).toBe('RELEASED')
  })

  it('REGRESSION: releasing twice does not pay the counselor twice', async () => {
    const { escrowId } = await bookAndFund()
    await ledger.markCounselorComplete(escrowId)
    await ledger.markClientComplete(escrowId)

    const first = fakeGateway()
    await ledger.releaseEscrow({
      escrowId,
      action: 'test-release',
      actorClass: 'SYSTEM',
      gateway: first.gateway,
    })

    expect(await credits(escrowId)).toHaveLength(1)

    const second = fakeGateway()
    await expect(
      ledger.releaseEscrow({
        escrowId,
        action: 'test-release-again',
        actorClass: 'SYSTEM',
        gateway: second.gateway,
      })
    ).rejects.toThrow(/RELEASED -> RELEASED/)

    // The assertion that matters. Before the guard in releaseEscrow, this was
    // 1, and a 10000 booking paid the counselor twice.
    expect(second.calls.transfers).toHaveLength(0)
    expect(await credits(escrowId)).toHaveLength(1)
  })

  it('releases even before the counselor has a payout account', async () => {
    // Owner decision 2026-10-14: the bank account matters only when the
    // counselor withdraws from the wallet, not at release.
    const { escrowId } = await bookAndFund()
    const { gateway, calls } = fakeGateway()
    gateway.isPayoutReady = async () => false

    await ledger.releaseEscrow({ escrowId, action: 'AUTO_RELEASE', actorClass: 'SYSTEM', gateway })

    const after = await prisma.escrowTransaction.findUnique({
      where: { id: escrowId },
      select: { status: true, gatewayTransferRef: true },
    })
    expect(after.status).toBe('RELEASED')
    expect(after.gatewayTransferRef).toMatch(/^wallet:/)
    expect(calls.transfers).toHaveLength(0)
    expect(await credits(escrowId)).toEqual([{ amountCents: 7_980 }])
  })
})

describe('concurrency', () => {
  // The failure this guards is a real operational one, not a theoretical race:
  // the cron job, the complete route and the dispute resolver can all decide
  // to release the same escrow within milliseconds of each other.
  //
  // A read-then-check cannot stop it. Both callers read HELD, both pass the
  // assert, and both reach the gateway. Only an atomic claim can, which is why
  // the status change is a conditional update rather than a check followed by
  // a write.
  it('REGRESSION: two simultaneous releases pay the counselor exactly once', async () => {
    const { escrowId } = await bookAndFund({ grossCents: 10_000 })
    await ledger.markCounselorComplete(escrowId)
    await ledger.markClientComplete(escrowId)

    // One shared gateway, so every transfer from either caller is counted.
    const { gateway, calls } = fakeGateway()

    const results = await Promise.allSettled([
      ledger.releaseEscrow({ escrowId, action: 'race-a', actorClass: 'SYSTEM', gateway }),
      ledger.releaseEscrow({ escrowId, action: 'race-b', actorClass: 'SYSTEM', gateway }),
    ])

    // The assertion that matters: the money moved once.
    expect(calls.transfers).toHaveLength(0)
    expect(await credits(escrowId)).toEqual([{ amountCents: 7_980 }])

    // Exactly one caller wins; the loser fails rather than silently no-opping,
    // so a caller is never told a payout happened when it did not.
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1)

    const escrow = await prisma.escrowTransaction.findUnique({ where: { id: escrowId } })
    expect(escrow.status).toBe('RELEASED')

    // One state change means one audit row for the release.
    const releaseRows = await prisma.escrowAuditTrail.count({
      where: { escrowId, newStatus: 'RELEASED' },
    })
    expect(releaseRows).toBe(1)
  })
})

/**
 * An escrow a card dispute froze before it was released.
 *
 * The money has already left MyVow -- the network gave it back to the buyer --
 * and nothing was ever credited to the counselor, so NOBODY is paid from here
 * and no second refund is issued. The refusal lives in releaseEscrow and
 * refundEscrow rather than in the admin route, because both have other callers
 * (the release cron, and refundUnusedSessions for packages) that a route-level
 * check would leave wide open.
 *
 * The sharpest case is the first one: an administrator reads a claim, decides
 * the counselor delivered properly, and resolves "no refund" -- which routes to
 * releaseEscrow and would credit the counselor's wallet for a charge the card
 * network had already taken back, with MyVow bearing the whole loss.
 */
describe('an escrow frozen by a chargeback', () => {
  const DISPUTE = 'dp_frozen_lifecycle'

  async function frozen() {
    const { escrowId } = await bookAndFund({ grossCents: 10_000 })
    await ledger.markCounselorComplete(escrowId)
    await ledger.markClientComplete(escrowId)
    // Exactly what recordChargeback's freeze writes.
    await ledger.transitionEscrow({
      escrowId,
      to: 'DISPUTED',
      action: 'CHARGEBACK_RECEIVED',
      actorClass: 'SYSTEM',
      data: { autoReleaseAt: null, chargebackAt: new Date(), chargebackDisputeId: DISPUTE },
    })
    return escrowId
  }

  it('refuses the no-refund resolution that would pay the counselor for money the network took back', async () => {
    const escrowId = await frozen()
    const { gateway, calls } = fakeGateway()

    await expect(
      ledger.releaseEscrow({
        escrowId,
        action: 'DISPUTE_RESOLVED_NO_REFUND',
        actorClass: 'ADMIN',
        gateway,
      })
    ).rejects.toThrow(/charged back/i)

    // Nothing paid, nothing moved, and the escrow is still frozen for the
    // network's decision.
    expect(await credits(escrowId)).toHaveLength(0)
    expect(calls.transfers).toHaveLength(0)
    const after = await prisma.escrowTransaction.findUnique({ where: { id: escrowId } })
    expect(after.status).toBe('DISPUTED')
    expect(after.chargebackAt).not.toBeNull()
  })

  it('names the dispute and says the outcome is the card network, not an admin decision', async () => {
    const escrowId = await frozen()
    const { gateway } = fakeGateway()
    await expect(
      ledger.releaseEscrow({ escrowId, action: 'DISPUTE_RESOLVED_NO_REFUND', actorClass: 'ADMIN', gateway })
    ).rejects.toThrow(new RegExp(DISPUTE))
    await expect(
      ledger.releaseEscrow({ escrowId, action: 'DISPUTE_RESOLVED_NO_REFUND', actorClass: 'ADMIN', gateway })
    ).rejects.toThrow(/card network/i)
  })

  it('refuses a full refund rather than issuing a second real refund on top of the chargeback', async () => {
    const escrowId = await frozen()
    const { gateway, calls } = fakeGateway()

    await expect(
      ledger.refundEscrow({
        escrowId,
        refundBps: 10_000,
        action: 'DISPUTE_RESOLVED_FULL',
        actorClass: 'ADMIN',
        gateway,
      })
    ).rejects.toThrow(/charged back/i)

    // The assertion that matters: the gateway was never asked to refund.
    expect(calls.refunds).toHaveLength(0)
    const after = await prisma.escrowTransaction.findUnique({ where: { id: escrowId } })
    expect(after.status).toBe('DISPUTED')
    expect(after.gatewayRefundRef).toBeNull()
  })

  it('refuses a partial refund, which would both refund twice and credit the counselor', async () => {
    const escrowId = await frozen()
    const { gateway, calls } = fakeGateway()

    await expect(
      ledger.refundEscrow({
        escrowId,
        refundBps: 5_000,
        action: 'DISPUTE_RESOLVED_PARTIAL',
        actorClass: 'ADMIN',
        gateway,
      })
    ).rejects.toThrow(/charged back/i)

    expect(calls.refunds).toHaveLength(0)
    expect(await credits(escrowId)).toHaveLength(0)
  })

  it('pays an escrow with no chargeback marker exactly as before', async () => {
    // The guard reads one column, so this is the proof it does not also stop
    // the ordinary path: same fixture, same calls, no marker.
    const { escrowId } = await bookAndFund({ grossCents: 10_000 })
    await ledger.markCounselorComplete(escrowId)
    await ledger.markClientComplete(escrowId)
    const { gateway } = fakeGateway()
    await ledger.releaseEscrow({ escrowId, action: 'AUTO_RELEASE', actorClass: 'SYSTEM', gateway })
    expect(await credits(escrowId)).toEqual([{ amountCents: 7_980 }])
  })
})

describe('audit trail', () => {
  // The trail is append-only at the database level, enforced by a trigger. A
  // test that only exercised the application code would not prove that.
  it('REGRESSION: rows cannot be updated or deleted', async () => {
    const { escrowId } = await bookAndFund()
    const entry = await prisma.escrowAuditTrail.findFirst({ where: { escrowId } })
    expect(entry).not.toBeNull()

    await expect(
      prisma.$executeRawUnsafe(
        `UPDATE escrow_audit_trail SET action = 'tampered' WHERE id = '${entry.id}'`
      )
    ).rejects.toThrow()

    await expect(
      prisma.$executeRawUnsafe(`DELETE FROM escrow_audit_trail WHERE id = '${entry.id}'`)
    ).rejects.toThrow()
  })

  /**
   * REGRESSION: the trail could not be edited, but it could be emptied.
   *
   * The guard asserted above is FOR EACH ROW, and Postgres never offers a
   * TRUNCATE to a row-level trigger. So the statement that removes every entry
   * at once was the one a financial audit trail did not refuse. Refused since
   * 20261027214040_remaining_append_only_logs_refuse_truncate.
   *
   * The attempt runs in a transaction that always rolls back: TRUNCATE is
   * transactional in Postgres, so if the guard ever goes missing this fails as
   * a test rather than emptying myvow_test for every suite that follows.
   */
  it('REGRESSION: the trail cannot be truncated', async () => {
    await bookAndFund()
    const before = await prisma.escrowAuditTrail.count()
    expect(before).toBeGreaterThan(0)

    await expect(
      prisma.$transaction(async (tx: { $executeRawUnsafe(sql: string): Promise<number> }) => {
        await tx.$executeRawUnsafe('TRUNCATE escrow_audit_trail')
        throw new Error('TRUNCATE was not refused')
      })
    ).rejects.toThrow(/escrow_audit_trail is append-only \(attempted TRUNCATE\)/)

    expect(await prisma.escrowAuditTrail.count()).toBe(before)
  })
})

// Makes this file a module. Without it TypeScript treats it as a global
// script, and its top-level TEST_DB/prisma collide with the identically named
// declarations in sibling integration suites.
export {}
