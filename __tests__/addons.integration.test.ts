/**
 * @jest-environment node
 */

/**
 * Add-ons against a real database (plan task C1; decision D12, amendment M8).
 *
 * These cases are about the fairness the add-on exists to create. The refund
 * policy denies a claim where the work was delivered as agreed and the buyer
 * then wanted more -- which is only just if the wanting has somewhere else to
 * go, and if the seller is free to say no to it without that counting against
 * them.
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
const { askForAddOn, answerAddOn, decideAddOn, listAddOns, markAddOnPaid, recordAddOnQuote, AddOnRefused } =
  require('@/lib/addons/addons') as typeof import('@/lib/addons/addons')
const { decryptFromBytes } = require('@/lib/encryption') as typeof import('@/lib/encryption')
/* eslint-enable @typescript-eslint/no-require-imports */

const STARTED = new Date('2026-12-01T09:00:00Z')
const ASKED = new Date('2026-12-02T09:00:00Z')
const DAY = 86_400_000

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0

async function makeUser(role: 'MEMBER' | 'COACH' = 'MEMBER') {
  n += 1
  return (
    await prisma.user.create({
      data: { email: `ao-${n}-${run}@example.test`, firstName: 'U', lastName: `N${n}`, role },
      select: { id: true },
    })
  ).id
}

/** A coach service order in progress: delivered, not yet accepted. */
async function job(opts: { status?: 'DELIVERED' | 'ACCEPTED' | 'REFUNDED' } = {}) {
  const buyer = await makeUser()
  const coachUserId = await makeUser('COACH')
  n += 1
  const counselor = await prisma.counselor.create({
    data: {
      userId: coachUserId,
      providerType: 'PASTORAL_COACH',
      firstName: 'C',
      lastName: `N${n}`,
      emailAddress: `ao-c-${n}-${run}@test.invalid`,
      hourlyRateCents: 10_000,
      isApproved: true,
      payoutsEnabled: false,
    },
    select: { id: true },
  })
  const profile = await prisma.coachProfile.create({
    data: {
      userId: coachUserId,
      handle: `ao-h-${n}-${run}`,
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
      slug: `ao-p-${n}-${run}`,
      productType: 'ONE_ON_ONE',
      title: 'A service',
      description: 'd',
      visibility: 'PUBLISHED',
      packages: { create: [{ tier: 'BASIC', name: 'Basic', priceCents: 30_000, currency: 'USD', deliveryDays: 3 }] },
    },
    select: { id: true, packages: { select: { id: true } } },
  })
  const order = await prisma.coachProductOrder.create({
    data: {
      productId: product.id,
      packageId: product.packages[0].id,
      counselorId: counselor.id,
      buyerUserId: buyer,
      titleSnapshot: 'A service',
      packageSnapshot: {},
      grossCents: 30_000,
      taxCents: 0,
      platformFeeBps: 1_700,
      platformTakeCents: 5_100,
      currency: 'USD',
      status: opts.status ?? 'DELIVERED',
      paidAt: STARTED,
      deliveredAt: STARTED,
      refundedAt: opts.status === 'REFUNDED' ? STARTED : null,
      stripePaymentIntentId: `pi_ao_${n}_${run}`,
    },
    select: { id: true },
  })
  return { orderId: order.id, buyerUserId: buyer, sellerUserId: coachUserId, counselorId: counselor.id }
}

const ask = (j: { orderId: string; buyerUserId: string }, text = 'Could you also cover the second half of the brief?') =>
  askForAddOn({
    parentSurface: 'COACH_ORDER',
    parentSurfaceId: j.orderId,
    buyerUserId: j.buyerUserId,
    request: text,
    now: ASKED,
  })

const rowOf = (id: string) => prisma.addOnRequest.findUniqueOrThrow({ where: { id } })

beforeEach(() => notify.mockReset())

beforeAll(async () => {
  const [{ current_database }] = await prisma.$queryRaw<{ current_database: string }[]>`SELECT current_database()`
  if (current_database !== TEST_DB) throw new Error(`Refusing to run against ${current_database}`)
})

afterAll(async () => {
  await prisma.$disconnect()
})

describe('asking for an add-on', () => {
  it('records the ask, encrypted, and tells the seller it is their choice', async () => {
    const j = await job()
    const { addOnId } = await ask(j)

    const row = await rowOf(addOnId)
    expect(row).toMatchObject({ status: 'ASKED', buyerUserId: j.buyerUserId, sellerUserId: j.sellerUserId })
    expect(Buffer.from(row.encryptedRequest).toString('utf8')).not.toContain('second half')
    expect(decryptFromBytes(Buffer.from(row.encryptedRequest))).toContain('second half')

    const notice = notify.mock.calls.map((c) => c[0]).find((x: { userId: string }) => x.userId === j.sellerUserId)
    expect(notice.message).toMatch(/do it at no charge, name a price/i)
    // The notice says the thing that protects the seller: declining is not a
    // failure to deliver.
    expect(notice.message).toMatch(/Saying no is not a failure to deliver/i)
  })

  it('refuses anybody but the buyer', async () => {
    const j = await job()
    await expect(
      askForAddOn({
        parentSurface: 'COACH_ORDER',
        parentSurfaceId: j.orderId,
        buyerUserId: j.sellerUserId,
        request: 'A seller asking themselves for more work, which is not a thing.',
        now: ASKED,
      })
    ).rejects.toMatchObject({ code: 'NOT_YOURS', status: 404 })
  })

  /**
   * An add-on extends work in progress. A finished job is bought again, not
   * reopened -- otherwise "add-on" becomes a way to drag settled work back
   * into negotiation at a price the seller has to argue about.
   */
  it('refuses a job that is over', async () => {
    const j = await job({ status: 'REFUNDED' })
    await expect(ask(j)).rejects.toMatchObject({ code: 'NOT_RUNNING', status: 409 })
  })

  it('refuses a surface where there is nothing to extend', async () => {
    await expect(
      askForAddOn({
        parentSurface: 'COURSE_SALE',
        parentSurfaceId: 'whatever',
        buyerUserId: 'nobody',
        request: 'Asking for an add-on on a course, which is bought finished.',
        now: ASKED,
      })
    ).rejects.toMatchObject({ code: 'WRONG_SURFACE', status: 409 })
  })

  it('insists on a request somebody could price', async () => {
    const j = await job()
    for (const text of ['', 'more', 'x'.repeat(2001)]) {
      await expect(ask(j, text)).rejects.toBeInstanceOf(AddOnRefused)
    }
  })
})

describe('the seller answers', () => {
  it('does it free, and the buyer accepts', async () => {
    const j = await job()
    const { addOnId } = await ask(j)

    const answered = await answerAddOn({
      addOnId,
      sellerUserId: j.sellerUserId,
      decision: 'free',
      reply: 'Happy to fold that in at no extra cost, it is a small addition.',
      now: ASKED,
    })
    expect(answered.status).toBe('OFFERED_FREE')
    expect((await rowOf(addOnId)).freeAgreed).toBe(true)

    const decided = await decideAddOn({ addOnId, buyerUserId: j.buyerUserId, decision: 'accept', now: ASKED })
    expect(decided.status).toBe('AGREED')
    expect((await rowOf(addOnId)).settledAt).not.toBeNull()
  })

  it('names a price, which is carried by a quote and settled when it is paid', async () => {
    const j = await job()
    const { addOnId } = await ask(j)
    await answerAddOn({
      addOnId,
      sellerUserId: j.sellerUserId,
      decision: 'priced',
      reply: 'That is a second piece of work; here is what it would cost.',
      priceCents: 9_000,
      now: ASKED,
    })
    expect((await rowOf(addOnId)).status).toBe('QUOTED')

    // The money is the ordinary quote path: nothing about an add-on's money is
    // new, which is the point.
    const quote = await prisma.serviceQuote.create({
      data: {
        counselorId: j.counselorId,
        subjectId: (await prisma.user.findUniqueOrThrow({ where: { id: j.buyerUserId }, select: { subjectId: true } })).subjectId as string,
        title: 'Add-on',
        amountCents: 9_000,
        currency: 'USD',
        includedDeliverables: 'the extra work',
        exclusions: 'nothing else',
        contentHash: 'a'.repeat(64),
        expiresAt: new Date(ASKED.getTime() + 7 * DAY),
        kind: 'ADD_ON',
      },
      select: { id: true },
    })
    await recordAddOnQuote(addOnId, quote.id)
    expect((await listAddOns({ parentSurface: 'COACH_ORDER', parentSurfaceId: j.orderId, viewerUserId: j.buyerUserId }))[0].priceCents).toBe(9_000)

    await markAddOnPaid(quote.id, ASKED)
    expect((await rowOf(addOnId)).status).toBe('AGREED')
  })

  /**
   * The rule that makes the refund policy fair: a seller may refuse work that
   * was never agreed, and refusing it is not a shortfall in what was.
   */
  it('can say no, and the buyer is told what that does and does not mean', async () => {
    const j = await job()
    const { addOnId } = await ask(j)
    notify.mockReset()

    const answered = await answerAddOn({
      addOnId,
      sellerUserId: j.sellerUserId,
      decision: 'decline',
      reply: 'That is a bigger piece of work than the one we agreed, and I cannot fit it in.',
      now: ASKED,
    })

    expect(answered.status).toBe('DECLINED')
    expect((await rowOf(addOnId)).settledAt).not.toBeNull()
    const notice = notify.mock.calls.map((c) => c[0]).find((x: { userId: string }) => x.userId === j.buyerUserId)
    expect(notice.message).toMatch(/What you agreed at the start still stands/i)
  })

  it('answers once, so a seller cannot re-price until the buyer gives in', async () => {
    const j = await job()
    const { addOnId } = await ask(j)
    await answerAddOn({
      addOnId,
      sellerUserId: j.sellerUserId,
      decision: 'priced',
      reply: 'Here is what the extra piece would cost to do properly.',
      priceCents: 5_000,
      now: ASKED,
    })
    await expect(
      answerAddOn({
        addOnId,
        sellerUserId: j.sellerUserId,
        decision: 'priced',
        reply: 'On reflection I would like rather more than I said before.',
        priceCents: 15_000,
        now: ASKED,
      })
    ).rejects.toMatchObject({ code: 'WRONG_STATE', status: 409 })
  })

  it('refuses a price that is not a price', async () => {
    const j = await job()
    const { addOnId } = await ask(j)
    await expect(
      answerAddOn({
        addOnId,
        sellerUserId: j.sellerUserId,
        decision: 'priced',
        reply: 'A priced answer with no actual price attached to it.',
        now: ASKED,
      })
    ).rejects.toMatchObject({ code: 'BAD_PRICE', status: 400 })
  })

  it('refuses anybody but the seller', async () => {
    const j = await job()
    const { addOnId } = await ask(j)
    await expect(
      answerAddOn({
        addOnId,
        sellerUserId: j.buyerUserId,
        decision: 'free',
        reply: 'A buyer answering their own request, which is not their move.',
        now: ASKED,
      })
    ).rejects.toMatchObject({ code: 'NOT_YOURS', status: 404 })
  })
})

describe('the buyer decides', () => {
  it('withdraws a request nobody has answered', async () => {
    const j = await job()
    const { addOnId } = await ask(j)
    expect(await decideAddOn({ addOnId, buyerUserId: j.buyerUserId, decision: 'withdraw', now: ASKED })).toEqual({
      status: 'WITHDRAWN',
    })
  })

  it('cannot withdraw one the seller has already answered', async () => {
    const j = await job()
    const { addOnId } = await ask(j)
    await answerAddOn({
      addOnId,
      sellerUserId: j.sellerUserId,
      decision: 'free',
      reply: 'Happy to do that one at no charge, it is quick.',
      now: ASKED,
    })
    await expect(
      decideAddOn({ addOnId, buyerUserId: j.buyerUserId, decision: 'withdraw', now: ASKED })
    ).rejects.toMatchObject({ code: 'WRONG_STATE' })
  })

  /**
   * A priced add-on is accepted by PAYING for it, so that the agreement and
   * the money are one act and neither can exist without the other.
   */
  it('cannot accept a priced add-on without paying for it', async () => {
    const j = await job()
    const { addOnId } = await ask(j)
    await answerAddOn({
      addOnId,
      sellerUserId: j.sellerUserId,
      decision: 'priced',
      reply: 'Here is what that extra piece of work would cost.',
      priceCents: 7_500,
      now: ASKED,
    })
    await expect(
      decideAddOn({ addOnId, buyerUserId: j.buyerUserId, decision: 'accept', now: ASKED })
    ).rejects.toMatchObject({ code: 'WRONG_STATE', status: 409 })
  })

  it('refuses anybody but the buyer', async () => {
    const j = await job()
    const { addOnId } = await ask(j)
    await expect(
      decideAddOn({ addOnId, buyerUserId: j.sellerUserId, decision: 'withdraw', now: ASKED })
    ).rejects.toMatchObject({ code: 'NOT_YOURS' })
  })
})

describe('listing them', () => {
  it('shows both parties the thread of asks and answers, decrypted', async () => {
    const j = await job()
    const { addOnId } = await ask(j, 'Please also include the summary document we discussed.')
    await answerAddOn({
      addOnId,
      sellerUserId: j.sellerUserId,
      decision: 'free',
      reply: 'Yes, I can add the summary document at no charge.',
      now: ASKED,
    })

    for (const viewer of [j.buyerUserId, j.sellerUserId]) {
      const list = await listAddOns({ parentSurface: 'COACH_ORDER', parentSurfaceId: j.orderId, viewerUserId: viewer })
      expect(list).toHaveLength(1)
      expect(list[0].request).toContain('summary document')
      expect(list[0].reply).toContain('at no charge')
      expect(list[0].freeAgreed).toBe(true)
    }
  })

  it('shows a stranger nothing', async () => {
    const j = await job()
    await ask(j)
    const stranger = await makeUser()
    expect(
      await listAddOns({ parentSurface: 'COACH_ORDER', parentSurfaceId: j.orderId, viewerUserId: stranger })
    ).toEqual([])
  })
})
