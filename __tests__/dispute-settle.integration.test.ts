/**
 * @jest-environment node
 */

/**
 * The party-to-party dispute flow against a real database (plan task B2;
 * decision D10, amendments M4 and M6).
 *
 * What these cases are really testing is the evenness of it: that neither side
 * can be worn down, that silence awards nobody the money, that a settlement
 * queues a real refund for the next Friday, and that a claim settled at
 * nothing puts the counselor back on the ordinary release path rather than
 * punishing them for having been claimed against.
 *
 * Run `npm run test:db:reset` first.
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

// The fourth surface (amendment M4). Stubbed at notify() so the role-aware
// emitter above it still runs: what is asserted is that the right PERSON is
// told, with the figure and the deadline in it.
const notify = jest.fn()
jest.mock('@/lib/notifications/notify', () => ({ notify: (...a: unknown[]) => notify(...a) }))

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const {
  respondToClaim,
  decideCounterOffer,
  withdrawClaim,
  escalateOverdueClaims,
  CLIENT_DECISION_HOURS,
} = require('@/lib/disputes/settle') as typeof import('@/lib/disputes/settle')
/* eslint-enable @typescript-eslint/no-require-imports */

const FILED = new Date('2026-10-19T16:00:00Z') // Monday
const REPLIED = new Date('2026-10-20T16:00:00Z') // Tuesday
const DECIDED = new Date('2026-10-21T16:00:00Z') // Wednesday
const THIS_FRIDAY = new Date('2026-10-23T13:00:00Z')
const HOUR = 3_600_000

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0

/**
 * A disputed session: an escrow frozen by the client's own claim, exactly as
 * the claim route leaves it. 10000 gross, 1700 platform, 8300 counselor.
 */
async function disputedSession(opts: { requestedBps?: number; status?: 'AWAITING_COUNSELOR' | 'AWAITING_CLIENT' } = {}) {
  n += 1
  const buyer = await prisma.user.create({
    data: { email: `ds-b-${n}-${run}@example.test`, firstName: 'B', lastName: `N${n}`, role: 'MEMBER' },
    select: { id: true, subjectId: true },
  })
  const sellerUser = await prisma.user.create({
    data: { email: `ds-s-${n}-${run}@example.test`, firstName: 'S', lastName: `N${n}`, role: 'COACH' },
    select: { id: true },
  })
  const counselor = await prisma.counselor.create({
    data: {
      userId: sellerUser.id,
      providerType: 'PASTORAL_COACH',
      firstName: 'C',
      lastName: `N${n}`,
      emailAddress: `ds-c-${n}-${run}@test.invalid`,
      hourlyRateCents: 10_000,
      isApproved: true,
      payoutsEnabled: false,
    },
    select: { id: true },
  })
  const escrow = await prisma.escrowTransaction.create({
    data: {
      subjectId: buyer.subjectId,
      counselorId: counselor.id,
      sourceCurrency: 'USD',
      targetCurrency: 'USD',
      grossAmountSourceCents: 10_000,
      grossAmountTargetCents: 10_000,
      platformFeeBps: 1_700,
      platformTakeCents: 1_700,
      counselorPayoutCents: 8_300,
      gatewayPaymentRef: `pi_ds_${n}_${run}`,
      status: 'DISPUTED',
      counselorCompletedAt: FILED,
      autoReleaseAt: null,
    },
    select: { id: true },
  })
  const claim = await prisma.disputeClaim.create({
    data: {
      escrowId: escrow.id,
      surfaceId: escrow.id,
      claimType: 'QUALITY_SHORTFALL',
      requestedRefundBps: opts.requestedBps ?? 8_000,
      encryptedClientStatement: Buffer.from('sealed'),
      counselorReplyDueAt: new Date(FILED.getTime() + 48 * HOUR),
      status: opts.status ?? 'AWAITING_COUNSELOR',
    },
    select: { id: true },
  })
  return { buyerUserId: buyer.id, sellerUserId: sellerUser.id, escrowId: escrow.id, claimId: claim.id }
}

const claimOf = (id: string) => prisma.disputeClaim.findUniqueOrThrow({ where: { id } })
const escrowOf = (id: string) => prisma.escrowTransaction.findUniqueOrThrow({ where: { id } })
const refundFor = (claimId: string) => prisma.refundRequest.findFirst({ where: { disputeClaimId: claimId } })

beforeEach(() => {
  notify.mockReset()
})

/** Every notice sent to one person, by title. */
const noticesFor = (userId: string) =>
  notify.mock.calls.map((c) => c[0]).filter((n: { userId: string }) => n.userId === userId)

beforeAll(async () => {
  const [{ current_database }] = await prisma.$queryRaw<{ current_database: string }[]>`SELECT current_database()`
  if (current_database !== TEST_DB) throw new Error(`Refusing to run against ${current_database}`)
})

afterAll(async () => {
  await prisma.$disconnect()
})

describe('the seller answers', () => {
  it('accepting the buyer figure ends it and queues the refund, with no staff involved', async () => {
    const s = await disputedSession({ requestedBps: 8_000 })

    const result = await respondToClaim({
      claimId: s.claimId,
      actorUserId: s.sellerUserId,
      statement: 'You are right that the second session fell short, and I would rather settle it.',
      now: REPLIED,
    })

    expect(result).toEqual({ status: 'RESOLVED', settledBps: 8_000 })
    const claim = await claimOf(s.claimId)
    expect(claim).toMatchObject({ status: 'RESOLVED', resolutionRefundBps: 8_000, settledBy: 'PARTIES' })
    // No administrator anywhere near it.
    expect(claim.resolvedByUserId).toBeNull()
    expect(claim.counselorRepliedAt).toEqual(REPLIED)

    const refund = await refundFor(s.claimId)
    expect(refund).toMatchObject({ status: 'AGREED', refundBps: 8_000, refundCents: 8_000, sellerUserId: s.sellerUserId })
    expect(refund?.dueRunAt.toISOString()).toBe(THIS_FRIDAY.toISOString())
    // The money stays frozen until the run sends it.
    expect((await escrowOf(s.escrowId)).status).toBe('DISPUTED')
  })

  it('countering starts the buyer own clock, the same 48 hours', async () => {
    const s = await disputedSession()

    const result = await respondToClaim({
      claimId: s.claimId,
      actorUserId: s.sellerUserId,
      statement: 'I delivered both sessions and the notes to the brief, but I will meet you part way.',
      counterOfferBps: 4_000,
      now: REPLIED,
    })

    expect(result).toEqual({ status: 'AWAITING_CLIENT' })
    const claim = await claimOf(s.claimId)
    expect(claim).toMatchObject({ status: 'AWAITING_CLIENT', counterOfferBps: 4_000 })
    expect(claim.counterOfferAt).toEqual(REPLIED)
    expect(claim.clientDecisionDueAt).toEqual(new Date(REPLIED.getTime() + CLIENT_DECISION_HOURS * HOUR))
    expect(await refundFor(s.claimId)).toBeNull()
  })

  /**
   * One offer each is the whole negotiation. An open exchange is a pressure
   * tactic against whichever party needs the money more, and the state table
   * makes a second offer impossible rather than merely discouraged.
   */
  it('refuses a second counter-offer', async () => {
    const s = await disputedSession()
    await respondToClaim({
      claimId: s.claimId,
      actorUserId: s.sellerUserId,
      statement: 'Here is my account of the work, and an offer to settle it.',
      counterOfferBps: 4_000,
      now: REPLIED,
    })
    await expect(
      respondToClaim({
        claimId: s.claimId,
        actorUserId: s.sellerUserId,
        statement: 'On reflection I would like to offer rather less than I did before.',
        counterOfferBps: 3_000,
        now: new Date(REPLIED.getTime() + HOUR),
      })
    ).rejects.toMatchObject({ code: 'ALREADY_ANSWERED', status: 409 })
    expect((await claimOf(s.claimId)).counterOfferBps).toBe(4_000)
  })

  it('refuses a counter-offer outside the band', async () => {
    const s = await disputedSession()
    for (const bps of [1_000, 2_999, 8_001, 9_000]) {
      await expect(
        respondToClaim({
          claimId: s.claimId,
          actorUserId: s.sellerUserId,
          statement: 'My account of the work, with an offer attached to it.',
          counterOfferBps: bps,
          now: REPLIED,
        })
      ).rejects.toThrow(/outside the policy/)
    }
    expect((await claimOf(s.claimId)).status).toBe('AWAITING_COUNSELOR')
  })

  it('allows the two outcomes the policy names outside the band', async () => {
    for (const bps of [0, 10_000]) {
      const s = await disputedSession()
      const r = await respondToClaim({
        claimId: s.claimId,
        actorUserId: s.sellerUserId,
        statement: 'My account of what was delivered, and what I think should happen.',
        counterOfferBps: bps,
        now: REPLIED,
      })
      expect(r.status).toBe('AWAITING_CLIENT')
    }
  })

  it('refuses anybody but the seller, and says nothing about the claim', async () => {
    const s = await disputedSession()
    for (const actor of [s.buyerUserId, 'somebody-else']) {
      await expect(
        respondToClaim({ claimId: s.claimId, actorUserId: actor, statement: 'A statement long enough to pass.', now: REPLIED })
      ).rejects.toMatchObject({ code: 'NOT_YOURS', status: 404 })
    }
  })

  it('insists on a statement a reviewer could read', async () => {
    const s = await disputedSession()
    await expect(
      respondToClaim({ claimId: s.claimId, actorUserId: s.sellerUserId, statement: 'no', now: REPLIED })
    ).rejects.toMatchObject({ code: 'BAD_STATEMENT', status: 400 })
  })
})

describe('the buyer decides', () => {
  async function countered(bps = 4_000) {
    const s = await disputedSession()
    await respondToClaim({
      claimId: s.claimId,
      actorUserId: s.sellerUserId,
      statement: 'My account of the work, and an offer to settle it here and now.',
      counterOfferBps: bps,
      now: REPLIED,
    })
    return s
  }

  it('accepting ends it at the counter-offer and queues that figure', async () => {
    const s = await countered(4_000)

    const result = await decideCounterOffer({ claimId: s.claimId, actorUserId: s.buyerUserId, accept: true, now: DECIDED })

    expect(result).toEqual({ status: 'RESOLVED', settledBps: 4_000 })
    const claim = await claimOf(s.claimId)
    expect(claim).toMatchObject({ status: 'RESOLVED', resolutionRefundBps: 4_000, settledBy: 'PARTIES' })
    expect((await refundFor(s.claimId))?.refundCents).toBe(4_000)
  })

  it('rejecting escalates to a human and moves no money', async () => {
    const s = await countered()

    const result = await decideCounterOffer({ claimId: s.claimId, actorUserId: s.buyerUserId, accept: false, now: DECIDED })

    expect(result).toEqual({ status: 'AWAITING_REVIEW' })
    expect((await claimOf(s.claimId)).status).toBe('AWAITING_REVIEW')
    expect(await refundFor(s.claimId)).toBeNull()
    expect((await escrowOf(s.escrowId)).status).toBe('DISPUTED')
  })

  /**
   * A settlement at nothing is not a punishment: the session goes back on the
   * ordinary release path, on the same clock as any other delivered session,
   * so a claim that fails costs the counselor nothing but the wait.
   */
  it('accepting a nil offer returns the session to its release path', async () => {
    const s = await countered(0)

    await decideCounterOffer({ claimId: s.claimId, actorUserId: s.buyerUserId, accept: true, now: DECIDED })

    expect(await refundFor(s.claimId)).toBeNull()
    const escrow = await escrowOf(s.escrowId)
    expect(escrow.status).toBe('HELD')
    expect(escrow.autoReleaseAt).toEqual(new Date(DECIDED.getTime() + 72 * HOUR))
    const trail = await prisma.escrowAuditTrail.findMany({ where: { escrowId: s.escrowId } })
    expect(trail.map((t) => t.triggeredByAction)).toContain('CLAIM_CLOSED_NO_REFUND')
  })

  it('refuses anybody but the buyer', async () => {
    const s = await countered()
    for (const actor of [s.sellerUserId, 'somebody-else']) {
      await expect(
        decideCounterOffer({ claimId: s.claimId, actorUserId: actor, accept: true, now: DECIDED })
      ).rejects.toMatchObject({ code: 'NOT_YOURS' })
    }
  })

  it('refuses when there is no offer to answer', async () => {
    const s = await disputedSession()
    await expect(
      decideCounterOffer({ claimId: s.claimId, actorUserId: s.buyerUserId, accept: true, now: DECIDED })
    ).rejects.toMatchObject({ code: 'NO_COUNTER_OFFER', status: 409 })
  })

  it('cannot be answered twice', async () => {
    const s = await countered()
    await decideCounterOffer({ claimId: s.claimId, actorUserId: s.buyerUserId, accept: true, now: DECIDED })
    await expect(
      decideCounterOffer({ claimId: s.claimId, actorUserId: s.buyerUserId, accept: false, now: DECIDED })
    ).rejects.toMatchObject({ code: 'NO_COUNTER_OFFER' })
  })
})

describe('withdrawing', () => {
  it('ends the claim and returns the session to its release path', async () => {
    const s = await disputedSession()
    expect(await withdrawClaim({ claimId: s.claimId, actorUserId: s.buyerUserId, now: DECIDED })).toEqual({
      status: 'WITHDRAWN',
    })
    expect((await claimOf(s.claimId)).status).toBe('WITHDRAWN')
    expect((await escrowOf(s.escrowId)).status).toBe('HELD')
  })

  it('is the buyer move alone', async () => {
    const s = await disputedSession()
    await expect(withdrawClaim({ claimId: s.claimId, actorUserId: s.sellerUserId, now: DECIDED })).rejects.toMatchObject({
      code: 'NOT_YOURS',
    })
  })
})

describe('silence', () => {
  /**
   * The single most important rule in the plan. A missed deadline escalates to
   * a person and awards nobody the money: a default-win on silence is how a
   * buyer gets free work, a default-loss is how a seller is robbed.
   */
  it('escalates a seller who never answered, and awards nothing', async () => {
    const s = await disputedSession()
    const after = new Date(FILED.getTime() + 49 * HOUR)

    expect((await escalateOverdueClaims(after)).escalated).toBeGreaterThanOrEqual(1)

    const claim = await claimOf(s.claimId)
    expect(claim.status).toBe('AWAITING_REVIEW')
    expect(claim.resolutionRefundBps).toBeNull()
    expect(await refundFor(s.claimId)).toBeNull()
  })

  it('escalates a buyer who never answered the offer, and awards nothing', async () => {
    const s = await disputedSession()
    await respondToClaim({
      claimId: s.claimId,
      actorUserId: s.sellerUserId,
      statement: 'My account of the work, with an offer to settle it.',
      counterOfferBps: 5_000,
      now: REPLIED,
    })
    const after = new Date(REPLIED.getTime() + 49 * HOUR)

    await escalateOverdueClaims(after)

    const claim = await claimOf(s.claimId)
    expect(claim.status).toBe('AWAITING_REVIEW')
    // The seller's offer is NOT taken as agreed just because the buyer went
    // quiet, and the buyer's ask is not granted either.
    expect(claim.resolutionRefundBps).toBeNull()
    expect(await refundFor(s.claimId)).toBeNull()
  })

  it('leaves a claim alone before its deadline', async () => {
    const s = await disputedSession()
    await escalateOverdueClaims(new Date(FILED.getTime() + 47 * HOUR))
    expect((await claimOf(s.claimId)).status).toBe('AWAITING_COUNSELOR')
  })

  it('never touches a claim that has ended', async () => {
    const s = await disputedSession()
    await withdrawClaim({ claimId: s.claimId, actorUserId: s.buyerUserId, now: DECIDED })
    await escalateOverdueClaims(new Date(FILED.getTime() + 400 * HOUR))
    expect((await claimOf(s.claimId)).status).toBe('WITHDRAWN')
  })
})

describe('an escrow a card dispute has emptied', () => {
  /**
   * There is no money left for the parties to divide: the buyer has it from
   * their bank and the counselor was credited nothing. Refused with the reason,
   * rather than letting them agree a figure that cannot be paid.
   */
  it('cannot be settled by either side', async () => {
    const s = await disputedSession()
    await prisma.escrowTransaction.update({
      where: { id: s.escrowId },
      data: { chargebackAt: REPLIED, chargebackDisputeId: `dp_ds_${run}` },
    })

    await expect(
      respondToClaim({
        claimId: s.claimId,
        actorUserId: s.sellerUserId,
        statement: 'I would like to settle this one rather than argue about it.',
        now: REPLIED,
      })
    ).rejects.toMatchObject({ code: 'FROZEN_BY_CHARGEBACK', status: 409 })

    expect(await refundFor(s.claimId)).toBeNull()
  })
})

/**
 * The fourth surface the owner asked for (amendment M4), and the fairness
 * argument behind it: both sides are on a clock, a deadline that passes in
 * silence decides the money, and somebody who was never told has not been
 * given a chance to answer.
 */
describe('what each side is told', () => {
  it('tells the buyer the offer, the figure and the deadline', async () => {
    const s = await disputedSession({ requestedBps: 8_000 })
    await respondToClaim({
      claimId: s.claimId,
      actorUserId: s.sellerUserId,
      statement: 'My account of the work, and an offer to settle it here.',
      counterOfferBps: 4_000,
      now: REPLIED,
    })

    const [notice] = noticesFor(s.buyerUserId)
    expect(notice.title).toMatch(/offer/i)
    expect(notice.message).toContain('40%')
    expect(notice.message).toContain('80%')
    // The deadline, in words, and what happens if they say nothing.
    expect(notice.message).toMatch(/Thursday/)
    expect(notice.message).toMatch(/letting the deadline pass/i)
    // The seller just acted; they are not told about their own click.
    expect(noticesFor(s.sellerUserId)).toHaveLength(0)
  })

  it('tells the buyer when the seller accepts, with the amount and the run', async () => {
    const s = await disputedSession({ requestedBps: 5_000 })
    await respondToClaim({
      claimId: s.claimId,
      actorUserId: s.sellerUserId,
      statement: 'You are right about the second session; let us settle it.',
      now: REPLIED,
    })

    const [notice] = noticesFor(s.buyerUserId)
    expect(notice.message).toContain('50%')
    expect(notice.message).toContain('$50.00')
    expect(notice.message).toMatch(/Friday/)
  })

  it('tells the seller what they keep when the buyer accepts', async () => {
    const s = await disputedSession()
    await respondToClaim({
      claimId: s.claimId,
      actorUserId: s.sellerUserId,
      statement: 'My account of the work, with an offer attached.',
      counterOfferBps: 3_000,
      now: REPLIED,
    })
    notify.mockReset()
    await decideCounterOffer({ claimId: s.claimId, actorUserId: s.buyerUserId, accept: true, now: DECIDED })

    const [notice] = noticesFor(s.sellerUserId)
    expect(notice.message).toContain('30%')
    expect(notice.message).toContain('70%')
    expect(noticesFor(s.buyerUserId)).toHaveLength(0)
  })

  it('tells both sides and the staff queue when it escalates on silence', async () => {
    const s = await disputedSession()
    const admin = await prisma.user.create({
      data: { email: `ds-admin-${Date.now()}-${run}@example.test`, firstName: 'A', lastName: 'D', role: 'ADMIN' },
      select: { id: true },
    })

    await escalateOverdueClaims(new Date(FILED.getTime() + 49 * HOUR))

    expect(noticesFor(s.buyerUserId)[0].message).toMatch(/did not answer within 48 hours/i)
    expect(noticesFor(s.sellerUserId)[0].message).toMatch(/did not answer within 48 hours/i)
    expect(noticesFor(admin.id).length).toBeGreaterThan(0)
    // The notice says what a reviewer does and does not weigh: conduct is
    // handled separately and cannot change the figure (amendment M3).
    expect(noticesFor(s.buyerUserId)[0].message).toMatch(/handled separately/i)
  })

  it('tells the seller a withdrawal costs them nothing', async () => {
    const s = await disputedSession()
    await withdrawClaim({ claimId: s.claimId, actorUserId: s.buyerUserId, now: DECIDED })
    expect(noticesFor(s.sellerUserId)[0].message).toMatch(/Nothing is held against you/i)
  })

  it('never puts the counseling in a notice, only figures and deadlines', async () => {
    const s = await disputedSession()
    await respondToClaim({
      claimId: s.claimId,
      actorUserId: s.sellerUserId,
      statement: 'The client disclosed something private that must never reach an email.',
      counterOfferBps: 4_000,
      now: REPLIED,
    })
    const everything = JSON.stringify(notify.mock.calls)
    expect(everything).not.toContain('disclosed something private')
  })
})
