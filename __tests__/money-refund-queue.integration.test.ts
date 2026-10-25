/**
 * @jest-environment node
 */

/**
 * The refund queue against a real database (plan task A2, amendment M5): an
 * agreed figure is written down, dated for a Friday run, and sent by that run
 * before any seller is paid.
 *
 * The surface refund paths are injected, so nothing here reaches a payment
 * processor; what is under test is the schedule, the claim, and the retry
 * behaviour. Run `npm run test:db:reset` first.
 */
export {}

jest.setTimeout(30_000)

const TEST_DB = 'myvow_test'
function testDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set; cannot derive the test database URL.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}
process.env.DATABASE_URL = testDatabaseUrl()

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const {
  queueRefund,
  settleRefunds,
  cancelRefund,
  PartialRefundNotSupportedError,
} = require('@/lib/money/refund-queue') as typeof import('@/lib/money/refund-queue')
/* eslint-enable @typescript-eslint/no-require-imports */
import type { RefundSenders } from '@/lib/money/refund-queue'

// Monday 2026-10-19 12:00 Eastern, and the Friday run that follows it.
const MONDAY = new Date('2026-10-19T16:00:00Z')
const AFTER_CUTOFF = new Date('2026-10-22T20:01:00Z') // Thursday 16:01 Eastern
const THIS_FRIDAY = new Date('2026-10-23T13:00:00Z')
const NEXT_FRIDAY = new Date('2026-10-30T13:00:00Z')

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0

function senders(overrides: Partial<RefundSenders> = {}): RefundSenders {
  const ok = async () => ({ ref: null })
  return {
    escrow: overrides.escrow ?? (async () => ({ ref: 're_escrow' })),
    shopItem: overrides.shopItem ?? ok,
    courseSale: overrides.courseSale ?? ok,
    coachOrder: overrides.coachOrder ?? ok,
  }
}

async function queueOne(opts: { bps?: number; agreedAt?: Date; claim?: string | null } = {}) {
  n += 1
  return queueRefund({
    surface: 'ESCROW',
    surfaceId: `escrow-${n}-${run}`,
    buyerUserId: `buyer-${n}-${run}`,
    sellerUserId: `seller-${n}-${run}`,
    refundBps: opts.bps ?? 5_000,
    refundCents: 5_000,
    retainedFeeCents: 712,
    disputeClaimId: opts.claim ?? null,
    agreedAt: opts.agreedAt ?? MONDAY,
  })
}

const rowOf = (id: string) => prisma.refundRequest.findUniqueOrThrow({ where: { id } })

/**
 * settleRefunds is a RUN, not a query: it settles everything that is due,
 * which is the whole point of it. In a shared test database that means a
 * refund another suite queued -- the dispute suites queue real ones -- is
 * swept up here too, and then the counts in these cases wander and the senders
 * are called with somebody else's ids. Clearing the unsettled queue before
 * each case is what makes "what is due" mean "what this case queued".
 *
 * Only unsettled rows: a SENT or CANCELLED one is somebody's record and the
 * cases below assert against those.
 */
beforeEach(async () => {
  await prisma.refundRequest.deleteMany({ where: { status: { in: ['AGREED', 'QUEUED', 'FAILED'] } } })
})

beforeAll(async () => {
  const [{ current_database }] = await prisma.$queryRaw<{ current_database: string }[]>`SELECT current_database()`
  if (current_database !== TEST_DB) throw new Error(`Refusing to run against ${current_database}`)
})

afterAll(async () => {
  await prisma.$disconnect()
})

describe('queueRefund', () => {
  it('writes the figure down and dates it for the next run', async () => {
    const { refundId, dueRunAt, alreadyQueued } = await queueOne()
    expect(alreadyQueued).toBe(false)
    expect(dueRunAt.toISOString()).toBe(THIS_FRIDAY.toISOString())
    const row = await rowOf(refundId)
    expect(row).toMatchObject({ status: 'AGREED', refundBps: 5_000, refundCents: 5_000, retainedFeeCents: 712 })
  })

  /** The owner's rule: past Thursday 4pm it waits for the next Friday. */
  it('dates a figure agreed after the cutoff for the following week', async () => {
    const { dueRunAt } = await queueOne({ agreedAt: AFTER_CUTOFF })
    expect(dueRunAt.toISOString()).toBe(NEXT_FRIDAY.toISOString())
  })

  it('is idempotent: a second call finds the row the first made', async () => {
    n += 1
    const input = {
      surface: 'ESCROW' as const,
      surfaceId: `escrow-dup-${n}-${run}`,
      buyerUserId: `buyer-${n}-${run}`,
      sellerUserId: null,
      refundBps: 10_000,
      refundCents: 3_500,
      agreedAt: MONDAY,
    }
    const first = await queueRefund(input)
    const second = await queueRefund(input)
    expect(second.refundId).toBe(first.refundId)
    expect(second.alreadyQueued).toBe(true)
    expect(await prisma.refundRequest.count({ where: { surfaceId: input.surfaceId } })).toBe(1)
  })

  it('is idempotent under two deliveries at the same moment', async () => {
    n += 1
    const input = {
      surface: 'ESCROW' as const,
      surfaceId: `escrow-race-${n}-${run}`,
      buyerUserId: `buyer-${n}-${run}`,
      sellerUserId: null,
      refundBps: 10_000,
      refundCents: 1_000,
      agreedAt: MONDAY,
    }
    const [a, b] = await Promise.all([queueRefund(input), queueRefund(input)])
    expect(a.refundId).toBe(b.refundId)
    expect(await prisma.refundRequest.count({ where: { surfaceId: input.surfaceId } })).toBe(1)
  })

  it('keeps two claims on the same purchase apart', async () => {
    n += 1
    const surfaceId = `escrow-twoclaims-${n}-${run}`
    const base = { surface: 'ESCROW' as const, surfaceId, buyerUserId: `b-${n}`, sellerUserId: null, refundCents: 500, agreedAt: MONDAY }
    const one = await queueRefund({ ...base, refundBps: 3_000, disputeClaimId: '11111111-1111-1111-1111-111111111111' })
    const two = await queueRefund({ ...base, refundBps: 4_000, disputeClaimId: '22222222-2222-2222-2222-222222222222' })
    expect(two.refundId).not.toBe(one.refundId)
  })

  it('refuses a figure outside the band, and a refund of nothing', async () => {
    await expect(queueOne({ bps: 1_000 })).rejects.toThrow(/outside the policy/)
    await expect(queueOne({ bps: 0 })).rejects.toThrow(/not a refund/)
  })

  /**
   * Never write down money the run cannot send: the shop, course and coach
   * paths refund a whole sale, so a partial figure on them is refused here
   * rather than queued and failed on a Friday.
   */
  it('refuses a partial figure on a surface that can only refund a whole sale', async () => {
    // Goods, not attended work: the policy settles a shop line or a course at
    // everything or nothing. A coach order is NOT here -- a gig is attended
    // work, the band applies to it, and refundOrderPartially sends it (plan
    // task B4).
    for (const surface of ['SHOP_ITEM', 'COURSE_SALE'] as const) {
      n += 1
      await expect(
        queueRefund({
          surface,
          surfaceId: `x-${n}-${run}`,
          buyerUserId: `b-${n}`,
          sellerUserId: `s-${n}`,
          refundBps: 5_000,
          refundCents: 2_500,
          agreedAt: MONDAY,
        })
      ).rejects.toThrow(PartialRefundNotSupportedError)
      expect(await prisma.refundRequest.count({ where: { surfaceId: `x-${n}-${run}` } })).toBe(0)
    }
  })

  it('accepts a partial figure on a coach order, where the band applies', async () => {
    n += 1
    const { refundId } = await queueRefund({
      surface: 'COACH_ORDER',
      surfaceId: `order-${n}-${run}`,
      buyerUserId: `b-${n}`,
      sellerUserId: `s-${n}`,
      refundBps: 4_000,
      refundCents: 12_000,
      agreedAt: MONDAY,
    })
    expect((await rowOf(refundId)).refundBps).toBe(4_000)
  })

  it('accepts a full refund on those surfaces', async () => {
    n += 1
    const { refundId } = await queueRefund({
      surface: 'COURSE_SALE',
      surfaceId: `sale-${n}-${run}`,
      buyerUserId: `b-${n}`,
      sellerUserId: `s-${n}`,
      refundBps: 10_000,
      refundCents: 10_000,
      agreedAt: MONDAY,
    })
    expect((await rowOf(refundId)).surface).toBe('COURSE_SALE')
  })
})

describe('settleRefunds', () => {
  it('sends nothing before the run it was dated for', async () => {
    const { refundId } = await queueOne()
    const escrow = jest.fn(async () => ({ ref: null }))
    const sent = await settleRefunds(new Date('2026-10-22T12:00:00Z'), senders({ escrow }))
    expect(escrow).not.toHaveBeenCalled()
    expect((await rowOf(refundId)).status).toBe('AGREED')
    expect(sent).toBe(0)
  })

  it('sends what is due, through the surface own refund path', async () => {
    const { refundId } = await queueOne({ bps: 6_000 })
    const escrow = jest.fn(async () => ({ ref: 're_123' }))
    const sent = await settleRefunds(THIS_FRIDAY, senders({ escrow }))

    expect(sent).toBeGreaterThanOrEqual(1)
    expect(escrow).toHaveBeenCalledWith(expect.objectContaining({ refundBps: 6_000 }))
    const row = await rowOf(refundId)
    expect(row.status).toBe('SENT')
    expect(row.sentAt).toEqual(THIS_FRIDAY)
    expect(row.gatewayRefundRef).toBe('re_123')
    expect(row.attempts).toBe(1)
  })

  it('sends a refund once, however often the run is repeated', async () => {
    const { refundId } = await queueOne()
    const escrow = jest.fn(async () => ({ ref: null }))
    await settleRefunds(THIS_FRIDAY, senders({ escrow }))
    const before = escrow.mock.calls.length
    await settleRefunds(THIS_FRIDAY, senders({ escrow }))
    expect(escrow.mock.calls.length).toBe(before)
    expect((await rowOf(refundId)).attempts).toBe(1)
  })

  it('oldest due first, so the queue is fair', async () => {
    const early = await queueOne({ agreedAt: MONDAY })
    const late = await queueOne({ agreedAt: AFTER_CUTOFF })
    const seen: string[] = []
    await settleRefunds(NEXT_FRIDAY, senders({ escrow: async (i) => { seen.push(i.escrowId); return { ref: null } } }))
    const earlyId = (await rowOf(early.refundId)).surfaceId
    const lateId = (await rowOf(late.refundId)).surfaceId
    expect(seen.indexOf(earlyId)).toBeLessThan(seen.indexOf(lateId))
  })

  /**
   * A refusal is not an ending. The buyer is still owed the money, so the row
   * records why and the next run tries again -- and the money is NOT quietly
   * dropped out of the queue.
   */
  it('records a failure with its reason, and the next run tries again', async () => {
    const { refundId } = await queueOne()
    let attempt = 0
    const escrow = jest.fn(async () => {
      attempt += 1
      if (attempt === 1) throw new Error('the card network refused this refund')
      return { ref: 're_second_try' }
    })

    expect(await settleRefunds(THIS_FRIDAY, senders({ escrow }))).toBe(0)
    const failed = await rowOf(refundId)
    expect(failed.status).toBe('FAILED')
    expect(failed.failureReason).toContain('card network refused')

    expect(await settleRefunds(NEXT_FRIDAY, senders({ escrow }))).toBeGreaterThanOrEqual(1)
    const sent = await rowOf(refundId)
    expect(sent.status).toBe('SENT')
    expect(sent.gatewayRefundRef).toBe('re_second_try')
  })

  it('truncates a very long failure reason to what the column holds', async () => {
    const { refundId } = await queueOne()
    const escrow = async () => {
      throw new Error('x'.repeat(500))
    }
    await settleRefunds(THIS_FRIDAY, senders({ escrow }))
    expect((await rowOf(refundId)).failureReason?.length).toBe(300)
  })

  it('one failing refund does not stop the rest of the queue', async () => {
    const bad = await queueOne()
    const good = await queueOne()
    const badId = (await rowOf(bad.refundId)).surfaceId
    const escrow = async (i: { escrowId: string }) => {
      if (i.escrowId === badId) throw new Error('refused')
      return { ref: null }
    }
    await settleRefunds(THIS_FRIDAY, senders({ escrow }))
    expect((await rowOf(bad.refundId)).status).toBe('FAILED')
    expect((await rowOf(good.refundId)).status).toBe('SENT')
  })

  it('stops at its limit and leaves the rest for the next pass', async () => {
    const a = await queueOne()
    const b = await queueOne()
    const sent = await settleRefunds(THIS_FRIDAY, senders(), { limit: 1 })
    expect(sent).toBe(1)
    const statuses = [(await rowOf(a.refundId)).status, (await rowOf(b.refundId)).status]
    expect(statuses.filter((s) => s === 'SENT')).toHaveLength(1)
  })
})

describe('cancelRefund', () => {
  it('ends a queued refund, naming the administrator and the reason', async () => {
    const { refundId } = await queueOne()
    expect(await cancelRefund({ refundId, adminUserId: 'admin-1', reason: 'duplicate of an earlier refund', now: MONDAY })).toBe(true)
    const row = await rowOf(refundId)
    expect(row).toMatchObject({ status: 'CANCELLED', cancelledByUserId: 'admin-1', failureReason: 'duplicate of an earlier refund' })
  })

  it('is refused without a real reason', async () => {
    const { refundId } = await queueOne()
    await expect(cancelRefund({ refundId, adminUserId: 'admin-1', reason: 'no' })).rejects.toThrow(/at least 10/)
  })

  it('cannot cancel a refund that has already been sent', async () => {
    const { refundId } = await queueOne()
    await settleRefunds(THIS_FRIDAY, senders())
    expect(await cancelRefund({ refundId, adminUserId: 'admin-1', reason: 'changed our mind about it' })).toBe(false)
    expect((await rowOf(refundId)).status).toBe('SENT')
  })

  it('a cancelled refund is never sent by a later run', async () => {
    const { refundId } = await queueOne()
    await cancelRefund({ refundId, adminUserId: 'admin-1', reason: 'the buyer withdrew the claim' })
    const escrow = jest.fn(async () => ({ ref: null }))
    await settleRefunds(NEXT_FRIDAY, senders({ escrow }))
    expect((await rowOf(refundId)).status).toBe('CANCELLED')
  })
})
