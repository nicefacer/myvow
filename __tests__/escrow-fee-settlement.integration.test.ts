/**
 * @jest-environment node
 */

/**
 * The marketplace fee, settled end to end against a real database.
 *
 * The fee is 17% platform take PLUS the payment processor's actual
 * transaction fee, both deducted from the counselor. The take is fixed at
 * booking; the processor fee is only known once the charge settles, so it is
 * read from the processor, recorded on the escrow, and the payout is settled
 * at release from the two recorded figures. These tests pin:
 *
 *   - $100.00 -> 1700 platform / 320 processor / 7980 counselor;
 *   - no recorded fee, no payout, and the escrow stays releasable;
 *   - the fee is read from the processor when the webhook did not record it;
 *   - a fee larger than the counselor's share pays zero, never negative;
 *   - refunds: the counselor bears the fee only on the part they keep;
 *   - one charge's fee is apportioned exactly across a package's sessions;
 *   - a fee in the wrong currency, or on a charge the ledger does not
 *     describe, is refused;
 *   - the settlement webhook reads the fee from Stripe's balance transaction;
 *   - a recorded fee cannot be rewritten.
 *
 * Set up the database once with `npm run test:db:setup`.
 */
import crypto from 'crypto'
import type Stripe from 'stripe'
import type { CheckoutRequest, SettledProcessorFee } from '@/lib/escrow/gateway'

const mockStripe = {
  checkout: { sessions: { retrieve: jest.fn() } },
  invoices: { retrieve: jest.fn() },
}
jest.mock('@/lib/stripe', () => ({
  get stripe() {
    return mockStripe
  },
}))

const TEST_DB = 'myvow_test'

function testDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set; cannot derive the test database URL.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}

// Before any module that constructs a PrismaClient is loaded.
process.env.DATABASE_URL = testDatabaseUrl()

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaClient } = require('@prisma/client')
const ledger = require('@/lib/escrow/ledger')
const { recordProcessorFee } = require('@/lib/escrow/processor-fee')
const { FakeGateway } = require('@/lib/escrow/gateway')
const { handleCheckoutCompleted } = require('@/lib/stripe-checkout')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

/** A fake whose charge references look like Stripe checkout sessions. */
class SessionGateway extends FakeGateway {
  async createCheckout(req: CheckoutRequest) {
    this.checkouts.push(req)
    return {
      checkoutUrl: `https://fake.test/checkout/${req.escrowId}`,
      paymentRef: `cs_test_${crypto.randomUUID()}`,
    }
  }
}

function settled(feeCents: number, chargeAmountCents: number, currency = 'usd'): SettledProcessorFee {
  return {
    status: 'settled',
    feeCents,
    feeCurrency: currency,
    chargeAmountCents,
    chargeCurrency: currency,
    feeRef: `txn_${crypto.randomUUID().slice(0, 8)}`,
  }
}

const SUBJECT_ID = '22222222-2222-4222-8222-222222222222'
let counselorId: string

beforeAll(async () => {
  const rows = (await prisma.$queryRawUnsafe('SELECT current_database()')) as {
    current_database: string
  }[]
  if (rows[0].current_database !== TEST_DB) {
    throw new Error(`Refusing to run: connected to "${rows[0].current_database}".`)
  }
  // Released money goes into the counselor's wallet (owner decision
  // 2026-10-14), so the counselor needs a MyVow account.
  const user = await prisma.user.create({
    data: { email: `fee-settlement-user-${Date.now()}@test.invalid`, firstName: 'Fee', lastName: 'Counselor', role: 'COACH' },
    select: { id: true },
  })
  const counselor = await prisma.counselor.create({
    data: {
      userId: user.id,
      providerType: 'PASTORAL_COACH',
      firstName: 'Fee',
      lastName: 'Counselor',
      emailAddress: `fee-settlement-${Date.now()}@test.invalid`,
      hourlyRateCents: 10_000,
      isApproved: true,
      approvedAt: new Date(),
      stripeConnectAccountId: `acct_fee_${Date.now()}`,
      payoutsEnabled: true,
    },
    select: { id: true },
  })
  counselorId = counselor.id
})

beforeEach(() => {
  jest.resetAllMocks()
})

afterAll(async () => {
  // No cleanup: escrow_audit_trail is append-only by trigger. The test
  // database is disposable (`npm run test:db:reset`).
  await prisma.$disconnect()
})

/** Books and funds an escrow; returns its id and the gateway used. */
async function funded(grossCents = 10_000, currency = 'USD') {
  const gateway = new SessionGateway()
  const { escrowId } = await ledger.createBooking({
    subjectId: SUBJECT_ID,
    counselorId,
    serviceId: null,
    grossCents,
    discountCents: 0,
    discountCodeId: null,
    currency,
    clientEmail: 'client@test.invalid',
    successUrl: 'https://myvow.test/ok',
    cancelUrl: 'https://myvow.test/cancel',
    gateway,
  })
  await ledger.transitionEscrow({
    escrowId,
    to: 'HELD',
    action: 'PAYMENT_CONFIRMED',
    actorClass: 'SYSTEM',
  })
  return { escrowId: escrowId as string, gateway }
}

async function completed(grossCents = 10_000) {
  const booked = await funded(grossCents)
  await ledger.markCounselorComplete(booked.escrowId)
  await ledger.markClientComplete(booked.escrowId)
  return booked
}

const row = (id: string) => prisma.escrowTransaction.findUnique({ where: { id } })

/**
 * What the counselor was paid for an escrow: the wallet credits released for
 * it (owner decision 2026-10-14 -- into the wallet, never straight to a bank).
 */
async function credits(escrowId: string) {
  const entries = await prisma.shopSellerLedgerEntry.findMany({ where: { sourceRef: `escrow:${escrowId}` } })
  return entries.map((e: { amountCents: number; kind: string }) => ({ amountCents: e.amountCents, kind: e.kind, escrowId }))
}

describe('release settles 17% plus the actual processor fee', () => {
  it('$100.00 with a $3.20 fee: 1700 platform / 320 processor / 7980 counselor', async () => {
    const { escrowId, gateway } = await completed(10_000)
    gateway.processorFee = settled(320, 10_000)

    const result = await ledger.releaseEscrow({
      escrowId,
      action: 'BOTH_PARTIES_COMPLETE',
      actorClass: 'SYSTEM',
      gateway,
    })

    expect(result).toEqual({ transferredCents: 7980 })
    expect(await credits(escrowId)).toEqual([
      expect.objectContaining({ amountCents: 7980, escrowId }),
    ])
    const after = await row(escrowId)
    expect(after.status).toBe('RELEASED')
    expect(after.platformTakeCents).toBe(1700)
    expect(after.processorFeeCents).toBe(320)
    expect(after.processorFeeCurrency).toBe('USD')
    expect(after.counselorProcessorFeeCents).toBe(320)
    expect(after.counselorTransferCents).toBe(7980)
    expect(after.gatewayTransferRef).toMatch(/^wallet:/)
    // Nothing goes to a bank at release.
    expect(gateway.transfers).toHaveLength(0)
    expect(
      after.platformTakeCents + after.counselorProcessorFeeCents + after.counselorTransferCents
    ).toBe(after.grossAmountSourceCents)
  })

  it('an odd amount sums exactly to the gross: $123.45 with a $3.88 fee', async () => {
    const { escrowId, gateway } = await completed(12_345)
    gateway.processorFee = settled(388, 12_345)

    await ledger.releaseEscrow({ escrowId, action: 'test', actorClass: 'SYSTEM', gateway })

    const after = await row(escrowId)
    expect(after.platformTakeCents).toBe(2098)
    expect(after.counselorTransferCents).toBe(9859)
    expect(after.platformTakeCents + 388 + after.counselorTransferCents).toBe(12_345)
  })

  it('pays NOTHING while the fee is unknown, and the escrow stays releasable', async () => {
    const { escrowId, gateway } = await completed(10_000)
    gateway.processorFee = { status: 'pending', reason: 'balance transaction not ready' }

    await expect(
      ledger.releaseEscrow({ escrowId, action: 'AUTO_RELEASE', actorClass: 'SYSTEM', gateway })
    ).rejects.toBeInstanceOf(ledger.ProcessorFeeNotRecordedError)

    const held = await row(escrowId)
    expect(held.status).toBe('HELD')
    expect(held.processorFeeCents).toBeNull()
    expect(held.counselorTransferCents).toBeNull()
    expect(held.releasedAt).toBeNull()
    expect(await credits(escrowId)).toHaveLength(0)
    expect(
      await prisma.escrowAuditTrail.count({ where: { escrowId, newStatus: 'RELEASED' } })
    ).toBe(0)

    // The next attempt, once the processor has the fee, pays normally.
    gateway.processorFee = settled(320, 10_000)
    await ledger.releaseEscrow({ escrowId, action: 'AUTO_RELEASE', actorClass: 'SYSTEM', gateway })
    expect(await credits(escrowId)).toEqual([expect.objectContaining({ amountCents: 7980 })])
  })

  it('refuses to pay when the processor cannot report its fee at all', async () => {
    const { escrowId, gateway } = await completed(10_000)
    gateway.processorFee = { status: 'unsupported', reason: 'no fee data for this charge' }

    await expect(
      ledger.releaseEscrow({ escrowId, action: 'test', actorClass: 'SYSTEM', gateway })
    ).rejects.toThrow('cannot be read')
    expect((await row(escrowId)).status).toBe('HELD')
    expect(await credits(escrowId)).toHaveLength(0)
  })

  it('uses the fee already recorded by the webhook without asking again', async () => {
    const { escrowId, gateway } = await completed(10_000)
    gateway.processorFee = settled(320, 10_000)
    await recordProcessorFee({ escrowId, gateway })
    expect(gateway.feeLookups).toHaveLength(1)

    // Whatever the processor would say now, the recorded figure governs.
    gateway.processorFee = settled(999, 10_000)
    await ledger.releaseEscrow({ escrowId, action: 'test', actorClass: 'SYSTEM', gateway })
    expect(gateway.feeLookups).toHaveLength(1)
    expect(await credits(escrowId)).toEqual([expect.objectContaining({ amountCents: 7980 })])
  })

  it('a fee larger than the counselor share pays zero, never a negative amount', async () => {
    // 30 cents: 5 platform, 25 counselor share; a 31-cent fee.
    const { escrowId, gateway } = await completed(30)
    gateway.processorFee = settled(31, 30)
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const result = await ledger.releaseEscrow({
        escrowId,
        action: 'test',
        actorClass: 'SYSTEM',
        gateway,
      })
      expect(result).toEqual({ transferredCents: 0 })
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining('platform bears the excess'),
        expect.objectContaining({ platformBearsCents: 6 })
      )
    } finally {
      warn.mockRestore()
    }
    const after = await row(escrowId)
    expect(after.status).toBe('RELEASED')
    expect(after.counselorProcessorFeeCents).toBe(25)
    expect(after.counselorTransferCents).toBe(0)
    expect(await credits(escrowId)).toHaveLength(0)
  })

  it('refuses to pay through a gateway that did not take the charge', async () => {
    const { escrowId, gateway } = await completed(10_000)
    gateway.processorFee = settled(320, 10_000)
    await prisma.escrowTransaction.update({
      where: { id: escrowId },
      data: { paymentGateway: 'PAYSTACK' },
    })
    await expect(
      ledger.releaseEscrow({ escrowId, action: 'test', actorClass: 'SYSTEM', gateway })
    ).rejects.toThrow('charged through PAYSTACK')
    expect(await credits(escrowId)).toHaveLength(0)
    expect(gateway.feeLookups).toHaveLength(0)
  })

  it('two simultaneous releases record the fee once and pay once', async () => {
    const { escrowId, gateway } = await completed(10_000)
    gateway.processorFee = settled(320, 10_000)

    const results = await Promise.allSettled([
      ledger.releaseEscrow({ escrowId, action: 'race-a', actorClass: 'SYSTEM', gateway }),
      ledger.releaseEscrow({ escrowId, action: 'race-b', actorClass: 'SYSTEM', gateway }),
    ])
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    expect(await credits(escrowId)).toHaveLength(1)
    expect(
      await prisma.escrowAuditTrail.count({ where: { escrowId, newStatus: 'RELEASED' } })
    ).toBe(1)
  })
})

describe('recording the fee', () => {
  it('refuses a fee in a different currency from the payout', async () => {
    const { escrowId, gateway } = await funded(10_000, 'EUR')
    gateway.processorFee = { ...settled(320, 10_000, 'eur'), feeCurrency: 'usd' }

    await expect(recordProcessorFee({ escrowId, gateway })).rejects.toThrow('took its fee in USD')
    expect((await row(escrowId)).processorFeeCents).toBeNull()
  })

  it('refuses a charge whose amount is not what the ledger holds', async () => {
    const { escrowId, gateway } = await funded(10_000)
    gateway.processorFee = settled(320, 9_000)

    await expect(recordProcessorFee({ escrowId, gateway })).rejects.toThrow('captured 9000')
    expect((await row(escrowId)).processorFeeCents).toBeNull()
  })

  it('records nothing for an escrow that has not been paid', async () => {
    const gateway = new SessionGateway()
    gateway.processorFee = settled(320, 10_000)
    const { escrowId } = await ledger.createBooking({
      subjectId: SUBJECT_ID,
      counselorId,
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
    expect(await recordProcessorFee({ escrowId, gateway })).toBeNull()
    expect(gateway.feeLookups).toHaveLength(0)
  })

  it("apportions one charge's fee across a package's sessions, summing exactly", async () => {
    const chargeRef = `cs_test_${crypto.randomUUID()}`
    const parts = [3333, 3333, 3334]
    const ids: string[] = []
    for (const [i, cents] of parts.entries()) {
      const created = await prisma.escrowTransaction.create({
        data: {
          subjectId: SUBJECT_ID,
          counselorId,
          sourceCurrency: 'USD',
          targetCurrency: 'USD',
          grossAmountSourceCents: cents,
          grossAmountTargetCents: cents,
          platformFeeBps: 1700,
          platformTakeCents: Math.floor((cents * 1700) / 10_000),
          counselorPayoutCents: cents - Math.floor((cents * 1700) / 10_000),
          gatewayPaymentRef: `${chargeRef}#${i + 1}`,
          gatewaySourceRef: chargeRef,
          packageSessionIndex: i + 1,
          status: 'HELD',
        },
        select: { id: true },
      })
      ids.push(created.id)
    }
    const gateway = new SessionGateway()
    gateway.processorFee = settled(320, 10_000)

    // Recording from the middle session records all three, once.
    const mine = await recordProcessorFee({ escrowId: ids[1], gateway })
    expect(mine).toEqual({ processorFeeCents: 106, processorFeeCurrency: 'USD' })
    expect(gateway.feeLookups).toEqual([chargeRef])

    const rows = await prisma.escrowTransaction.findMany({
      where: { id: { in: ids } },
      orderBy: { packageSessionIndex: 'asc' },
      select: { processorFeeCents: true },
    })
    expect(rows.map((r: { processorFeeCents: number }) => r.processorFeeCents)).toEqual([106, 106, 108])

    // A second recorder finds it done and changes nothing.
    gateway.processorFee = settled(999, 10_000)
    expect(await recordProcessorFee({ escrowId: ids[2], gateway })).toEqual({
      processorFeeCents: 108,
      processorFeeCurrency: 'USD',
    })
  })

  it('a recorded fee cannot be rewritten, even by a direct update', async () => {
    const { escrowId, gateway } = await funded(10_000)
    gateway.processorFee = settled(320, 10_000)
    await recordProcessorFee({ escrowId, gateway })

    await expect(
      prisma.escrowTransaction.update({ where: { id: escrowId }, data: { processorFeeCents: 0 } })
    ).rejects.toThrow(/already recorded/)
  })
})

describe('refunds and the processor fee', () => {
  it('a 50% refund: the counselor keeps 4150, bears half the fee, and is paid 3990', async () => {
    const { escrowId, gateway } = await completed(10_000)
    gateway.processorFee = settled(320, 10_000)
    await ledger.transitionEscrow({
      escrowId,
      to: 'DISPUTED',
      action: 'CLIENT_DISPUTE',
      actorClass: 'CLIENT',
    })

    const result = await ledger.refundEscrow({
      escrowId,
      refundBps: 5000,
      action: 'DISPUTE_RESOLVED_PARTIAL',
      actorClass: 'ADMIN',
      gateway,
    })

    expect(result).toEqual({ clientRefundCents: 5000, counselorTransferCents: 3990 })
    expect(gateway.refunds).toEqual([expect.objectContaining({ amountCents: 5000 })])
    expect(await credits(escrowId)).toEqual([expect.objectContaining({ amountCents: 3990 })])
    const after = await row(escrowId)
    expect(after.status).toBe('PARTIALLY_REFUNDED')
    expect(after.refundedCents).toBe(5000)
    expect(after.counselorProcessorFeeCents).toBe(160)
    expect(after.counselorTransferCents).toBe(3990)
    expect(after.gatewayTransferRef).toMatch(/^wallet:/)
    // Every cent of the charge is accounted for: the client's refund, the
    // take the platform keeps (1700 less its 850 giveback, out of which it
    // bears its own 160 of the fee), the counselor's 160 of the fee, and the
    // counselor's transfer.
    const platformKeeps = after.platformTakeCents - 850
    expect(
      after.refundedCents + platformKeeps + after.counselorProcessorFeeCents + after.counselorTransferCents
    ).toBe(after.grossAmountSourceCents)
  })

  it('a partial refund with no recorded fee refunds nothing and pays nothing', async () => {
    const { escrowId, gateway } = await completed(10_000)
    gateway.processorFee = { status: 'pending', reason: 'not yet' }
    await ledger.transitionEscrow({
      escrowId,
      to: 'DISPUTED',
      action: 'CLIENT_DISPUTE',
      actorClass: 'CLIENT',
    })

    await expect(
      ledger.refundEscrow({
        escrowId,
        refundBps: 5000,
        action: 'DISPUTE_RESOLVED_PARTIAL',
        actorClass: 'ADMIN',
        gateway,
      })
    ).rejects.toBeInstanceOf(ledger.ProcessorFeeNotRecordedError)
    expect(gateway.refunds).toHaveLength(0)
    expect(await credits(escrowId)).toHaveLength(0)
    expect((await row(escrowId)).status).toBe('DISPUTED')
  })

  it('a full refund needs no fee: the counselor keeps nothing and bears none of it', async () => {
    const { escrowId, gateway } = await funded(10_000)
    gateway.processorFee = { status: 'pending', reason: 'not yet' }

    const result = await ledger.refundEscrow({
      escrowId,
      refundBps: 10_000,
      action: 'ADMIN_REFUND',
      actorClass: 'ADMIN',
      gateway,
    })

    expect(result).toEqual({ clientRefundCents: 10_000, counselorTransferCents: 0 })
    expect(await credits(escrowId)).toHaveLength(0)
    const after = await row(escrowId)
    expect(after.status).toBe('REFUNDED')
    expect(after.counselorProcessorFeeCents).toBe(0)
    expect(after.counselorTransferCents).toBe(0)
  })

  it('refuses an illegal refund before any money moves', async () => {
    // HELD cannot go to PARTIALLY_REFUNDED; before this change the refund was
    // issued at the gateway and only then rejected by the state machine.
    const { escrowId, gateway } = await funded(10_000)
    gateway.processorFee = settled(320, 10_000)
    await expect(
      ledger.refundEscrow({
        escrowId,
        refundBps: 5000,
        action: 'ADMIN_REFUND',
        actorClass: 'ADMIN',
        gateway,
      })
    ).rejects.toThrow('HELD -> PARTIALLY_REFUNDED')
    expect(gateway.refunds).toHaveLength(0)
  })

  it('a duplicate partial resolution pays the counselor once', async () => {
    const { escrowId, gateway } = await completed(10_000)
    gateway.processorFee = settled(320, 10_000)
    await ledger.transitionEscrow({
      escrowId,
      to: 'DISPUTED',
      action: 'CLIENT_DISPUTE',
      actorClass: 'CLIENT',
    })
    const args = {
      escrowId,
      refundBps: 5000,
      action: 'DISPUTE_RESOLVED_PARTIAL',
      actorClass: 'ADMIN',
      gateway,
    }
    await Promise.allSettled([ledger.refundEscrow(args), ledger.refundEscrow(args)])
    expect(await credits(escrowId)).toHaveLength(1)
    expect(
      await prisma.escrowAuditTrail.count({ where: { escrowId, newStatus: 'PARTIALLY_REFUNDED' } })
    ).toBe(1)
  })
})

describe('the settlement webhook reads the fee from Stripe', () => {
  it("records balance_transaction.fee when a session's payment completes", async () => {
    const gateway = new SessionGateway()
    const { escrowId } = await ledger.createBooking({
      subjectId: SUBJECT_ID,
      counselorId,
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
    const { gatewayPaymentRef } = await row(escrowId)

    // As Stripe returns the session for
    // expand: ['payment_intent.latest_charge.balance_transaction'].
    mockStripe.checkout.sessions.retrieve.mockResolvedValue({
      id: gatewayPaymentRef,
      object: 'checkout.session',
      payment_status: 'paid',
      payment_intent: {
        id: 'pi_hook',
        object: 'payment_intent',
        status: 'succeeded',
        latest_charge: {
          id: 'ch_hook',
          object: 'charge',
          status: 'succeeded',
          paid: true,
          amount: 10_000,
          amount_captured: 10_000,
          currency: 'usd',
          balance_transaction: {
            id: 'txn_hook',
            object: 'balance_transaction',
            amount: 10_000,
            currency: 'usd',
            fee: 320,
            net: 9_680,
            fee_details: [
              { amount: 320, application: null, currency: 'usd', description: 'Stripe processing fees', type: 'stripe_fee' },
            ],
          },
        },
      },
    })

    await handleCheckoutCompleted('counseling_session', {
      id: gatewayPaymentRef,
      metadata: { type: 'counseling_escrow', escrowId },
    } as unknown as Stripe.Checkout.Session)

    expect(mockStripe.checkout.sessions.retrieve).toHaveBeenCalledWith(gatewayPaymentRef, {
      expand: ['payment_intent.latest_charge.balance_transaction'],
    })
    const after = await row(escrowId)
    expect(after.status).toBe('HELD')
    expect(after.processorFeeCents).toBe(320)
    expect(after.processorFeeRef).toBe('txn_hook')
  })

  it('does not fail the webhook when Stripe has not settled the fee yet', async () => {
    const gateway = new SessionGateway()
    const { escrowId } = await ledger.createBooking({
      subjectId: SUBJECT_ID,
      counselorId,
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
    mockStripe.checkout.sessions.retrieve.mockRejectedValue(new Error('Stripe unavailable'))
    const error = jest.spyOn(console, 'error').mockImplementation(() => {})
    try {
      await expect(
        handleCheckoutCompleted('counseling_session', {
          id: 'cs_x',
          metadata: { type: 'counseling_escrow', escrowId },
        } as unknown as Stripe.Checkout.Session)
      ).resolves.toBeUndefined()
      expect(error).toHaveBeenCalled()
    } finally {
      error.mockRestore()
    }
    const after = await row(escrowId)
    expect(after.status).toBe('HELD')
    expect(after.processorFeeCents).toBeNull()
  })
})

export {}
