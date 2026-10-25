/**
 * @jest-environment node
 */

/**
 * What the claim screens read (src/lib/disputes/views.ts).
 *
 * The screens themselves are thin; the judgement is here, and two parts of it
 * are worth pinning. WHOSE TURN IT IS, because a screen that shows the wrong
 * party waiting is how somebody misses a 48-hour deadline and loses the choice
 * to a reviewer. And WHO MAY SEE A CLAIM, because a dispute thread is the most
 * sensitive text in the money system and a stranger must learn nothing from
 * asking -- not even that the claim exists.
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

const notify = jest.fn()
jest.mock('@/lib/notifications/notify', () => ({ notify: (...a: unknown[]) => notify(...a) }))

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const { listClaimsFor, claimDetailFor, claimability, surfaceLabel } =
  require('@/lib/disputes/views') as typeof import('@/lib/disputes/views')
const { fileClaim } = require('@/lib/disputes/file') as typeof import('@/lib/disputes/file')
const { adapterFor } = require('@/lib/disputes/surfaces') as typeof import('@/lib/disputes/surfaces')
const { respondToClaim, decideCounterOffer } = require('@/lib/disputes/settle') as typeof import('@/lib/disputes/settle')
/* eslint-enable @typescript-eslint/no-require-imports */

const PAID = new Date('2026-12-01T09:00:00Z')
const FILED = new Date('2026-12-02T09:00:00Z')
const HOUR = 3_600_000

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0

async function makeUser(role: 'MEMBER' | 'COACH' | 'ADMIN' = 'MEMBER') {
  n += 1
  return (
    await prisma.user.create({
      data: { email: `dv-${n}-${run}@example.test`, firstName: 'U', lastName: `N${n}`, role },
      select: { id: true },
    })
  ).id
}

/** A delivered coach service order, the surface with a full party stage. */
async function order() {
  const buyer = await makeUser()
  const coachUserId = await makeUser('COACH')
  n += 1
  const counselor = await prisma.counselor.create({
    data: {
      userId: coachUserId,
      providerType: 'PASTORAL_COACH',
      firstName: 'C',
      lastName: `N${n}`,
      emailAddress: `dv-c-${n}-${run}@test.invalid`,
      hourlyRateCents: 10_000,
      isApproved: true,
      payoutsEnabled: false,
    },
    select: { id: true },
  })
  const profile = await prisma.coachProfile.create({
    data: {
      userId: coachUserId,
      handle: `dv-h-${n}-${run}`,
      displayName: 'Coach',
      title: 'T',
      about: 'a',
      isPublished: true,
      counselorId: counselor.id,
    },
    select: { id: true },
  })
  const product = await prisma.coachProduct.create({
    data: {
      profileId: profile.id,
      slug: `dv-p-${n}-${run}`,
      productType: 'ONE_ON_ONE',
      title: 'A service',
      description: 'd',
      visibility: 'PUBLISHED',
      packages: { create: [{ tier: 'BASIC', name: 'Basic', priceCents: 20_000, currency: 'USD', deliveryDays: 3 }] },
    },
    select: { id: true, packages: { select: { id: true } } },
  })
  const row = await prisma.coachProductOrder.create({
    data: {
      productId: product.id,
      packageId: product.packages[0].id,
      counselorId: counselor.id,
      buyerUserId: buyer,
      titleSnapshot: 'A service',
      packageSnapshot: {},
      grossCents: 20_000,
      taxCents: 0,
      platformFeeBps: 1_700,
      platformTakeCents: 3_400,
      currency: 'USD',
      status: 'DELIVERED',
      paidAt: PAID,
      deliveredAt: PAID,
      stripePaymentIntentId: `pi_dv_${n}_${run}`,
    },
    select: { id: true },
  })
  return { orderId: row.id, buyerUserId: buyer, sellerUserId: coachUserId }
}

const raise = (o: { orderId: string; buyerUserId: string }, bps = 6_000) =>
  fileClaim({
    surface: 'COACH_ORDER',
    surfaceId: o.orderId,
    buyerUserId: o.buyerUserId,
    claimType: 'QUALITY_SHORTFALL',
    requestedRefundBps: bps,
    statement: 'Two of the four things we agreed are missing from what was delivered.',
    now: FILED,
  })

beforeEach(() => notify.mockReset())

beforeAll(async () => {
  const [{ current_database }] = await prisma.$queryRaw<{ current_database: string }[]>`SELECT current_database()`
  if (current_database !== TEST_DB) throw new Error(`Refusing to run against ${current_database}`)
})

afterAll(async () => {
  await prisma.$disconnect()
})

describe('whose turn it is', () => {
  it('is the seller, with their deadline, while they have not answered', async () => {
    const o = await order()
    const filed = await raise(o)

    const detail = await claimDetailFor(filed.claimId, o.buyerUserId)
    expect(detail?.turn).toEqual({ who: 'SELLER', dueAt: new Date(FILED.getTime() + 48 * HOUR) })
    expect(detail?.open).toBe(true)
  })

  it('is the buyer, with their own deadline, once an offer is on the table', async () => {
    const o = await order()
    const filed = await raise(o)
    await respondToClaim({
      claimId: filed.claimId,
      actorUserId: o.sellerUserId,
      statement: 'I delivered what the brief asked for, but here is an offer to settle it.',
      counterOfferBps: 4_000,
      now: FILED,
    })

    const detail = await claimDetailFor(filed.claimId, o.buyerUserId)
    expect(detail?.turn).toEqual({ who: 'BUYER', dueAt: new Date(FILED.getTime() + 48 * HOUR) })
    // And the figure is shown as money, both ways, so nobody has to work it out.
    expect(detail?.counterOfferBps).toBe(4_000)
    expect(detail?.refundCentsAtCounterOffer).toBe(8_000)
    expect(detail?.refundCentsAtRequested).toBe(12_000)
  })

  it('is MyVow once it has escalated, with no deadline on either party', async () => {
    const o = await order()
    const filed = await raise(o)
    await respondToClaim({
      claimId: filed.claimId,
      actorUserId: o.sellerUserId,
      statement: 'My account of the work, with an offer attached to it.',
      counterOfferBps: 3_000,
      now: FILED,
    })
    await decideCounterOffer({ claimId: filed.claimId, actorUserId: o.buyerUserId, accept: false, now: FILED })

    const detail = await claimDetailFor(filed.claimId, o.sellerUserId)
    expect(detail?.turn).toEqual({ who: 'MYVOW', dueAt: null })
  })

  it('is nobody once it is settled, and the refund names its Friday', async () => {
    const o = await order()
    const filed = await raise(o, 5_000)
    await respondToClaim({
      claimId: filed.claimId,
      actorUserId: o.sellerUserId,
      statement: 'You are right about the second half; let us settle it there.',
      now: FILED,
    })

    const detail = await claimDetailFor(filed.claimId, o.buyerUserId)
    expect(detail?.turn).toEqual({ who: 'NOBODY', dueAt: null })
    expect(detail?.resolvedBps).toBe(5_000)
    expect(detail?.settledBy).toBe('PARTIES')
    // Friday 4 December 2026, the first run after the claim settled.
    expect(detail?.refundDueAt?.toISOString()).toBe('2026-12-04T14:00:00.000Z')
  })
})

describe('who may see a claim', () => {
  it('shows each party their own side, and both accounts to both of them', async () => {
    const o = await order()
    const filed = await raise(o)
    await respondToClaim({
      claimId: filed.claimId,
      actorUserId: o.sellerUserId,
      statement: 'My account of the work, which the client is entitled to read.',
      counterOfferBps: 4_000,
      now: FILED,
    })

    const asBuyer = await claimDetailFor(filed.claimId, o.buyerUserId)
    const asSeller = await claimDetailFor(filed.claimId, o.sellerUserId)
    expect(asBuyer?.role).toBe('BUYER')
    expect(asSeller?.role).toBe('SELLER')
    // A buyer who cannot read the answer cannot decide whether to accept it.
    expect(asBuyer?.sellerReply).toContain('entitled to read')
    expect(asSeller?.clientStatement).toContain('Two of the four things')
  })

  it('tells a stranger nothing at all', async () => {
    const o = await order()
    const filed = await raise(o)
    const stranger = await makeUser()
    expect(await claimDetailFor(filed.claimId, stranger)).toBeNull()
    const { asBuyer, asSeller } = await listClaimsFor(stranger)
    expect(asBuyer).toEqual([])
    expect(asSeller).toEqual([])
  })

  it('lets an administrator see it, because they may have to decide it', async () => {
    const o = await order()
    const filed = await raise(o)
    const admin = await makeUser('ADMIN')
    const detail = await claimDetailFor(filed.claimId, admin)
    expect(detail?.role).toBe('ADMIN')
  })
})

describe('the lists each side gets', () => {
  it('puts a claim on the buyer list and the seller list, and nowhere else', async () => {
    const o = await order()
    const filed = await raise(o)

    const buyerSide = await listClaimsFor(o.buyerUserId)
    expect(buyerSide.asBuyer.map((c) => c.id)).toContain(filed.claimId)
    expect(buyerSide.asSeller).toEqual([])

    const sellerSide = await listClaimsFor(o.sellerUserId)
    expect(sellerSide.asSeller.map((c) => c.id)).toContain(filed.claimId)
    expect(sellerSide.asBuyer).toEqual([])
  })

  it('carries the figures and the label a card needs', async () => {
    const o = await order()
    const filed = await raise(o, 7_000)
    const [card] = (await listClaimsFor(o.buyerUserId)).asBuyer.filter((c) => c.id === filed.claimId)
    expect(card).toMatchObject({
      surface: 'COACH_ORDER',
      requestedBps: 7_000,
      grossCents: 20_000,
      currency: 'USD',
      open: true,
    })
    expect(surfaceLabel(card.surface)).toBe('Coach service')
  })
})

/**
 * The claim list is built from the person's own purchases outwards, which is
 * what stops it going blind once the platform is busy. If this is wrong the
 * lists above are wrong in the worst way available: a dispute that exists and
 * is nowhere on the screen of the person it belongs to.
 */
describe('finding a person claims from their own purchases', () => {
  it('names the rows each side owns, and nobody else', async () => {
    const o = await order()
    const other = await order()

    const buyer = await adapterFor('COACH_ORDER').mine(o.buyerUserId)
    expect(buyer.asBuyer).toContain(o.orderId)
    expect(buyer.asBuyer).not.toContain(other.orderId)
    expect(buyer.asSeller).toEqual([])

    const seller = await adapterFor('COACH_ORDER').mine(o.sellerUserId)
    expect(seller.asSeller).toContain(o.orderId)
    expect(seller.asSeller).not.toContain(other.orderId)
    expect(seller.asBuyer).toEqual([])

    const stranger = await adapterFor('COACH_ORDER').mine(await makeUser())
    expect(stranger).toEqual({ asBuyer: [], asSeller: [] })
  })

  /**
   * Newer claims belonging to other people used to push a person's own claim
   * off their list once there were enough of them. There is no list bound any
   * more, so a claim filed first survives any number of later ones.
   */
  it('keeps a claim on its own list behind newer claims from other people', async () => {
    const o = await order()
    const filed = await raise(o)
    for (let i = 0; i < 3; i += 1) await raise(await order())

    const buyerSide = await listClaimsFor(o.buyerUserId)
    expect(buyerSide.asBuyer.map((c) => c.id)).toEqual([filed.claimId])
  })
})

describe('whether a claim can be raised at all', () => {
  it('says yes on a live order, with the money the screen needs', async () => {
    const o = await order()
    const can = await claimability({ surface: 'COACH_ORDER', surfaceId: o.orderId, buyerUserId: o.buyerUserId }, FILED)
    expect(can).toMatchObject({ canClaim: true, reason: null, grossCents: 20_000, currency: 'USD' })
  })

  /** So the button is never offered where pressing it would be refused. */
  it('says no once a claim exists, and gives the reason to show', async () => {
    const o = await order()
    await raise(o)
    const can = await claimability({ surface: 'COACH_ORDER', surfaceId: o.orderId, buyerUserId: o.buyerUserId }, FILED)
    expect(can?.canClaim).toBe(false)
    expect(can?.reason).toMatch(/already a claim/i)
  })

  it('answers nothing for somebody else purchase', async () => {
    const o = await order()
    const stranger = await makeUser()
    expect(
      await claimability({ surface: 'COACH_ORDER', surfaceId: o.orderId, buyerUserId: stranger }, FILED)
    ).toBeNull()
  })
})
