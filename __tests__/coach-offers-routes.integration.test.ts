/**
 * @jest-environment node
 */

/**
 * The in-chat offer routes end to end against a real database, session
 * mocked. The escrow ledger is mocked (what is pinned is whether and when it
 * is called); the clinical gate is REAL, so a clinical therapist's offer is
 * refused by the same code a booking is. Run `npm run test:db:reset` first.
 */
export {}

const TEST_DB = 'myvow_test'
function testDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set; cannot derive the test database URL.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}
process.env.DATABASE_URL = testDatabaseUrl()

const getServerSession = jest.fn()
jest.mock('next-auth', () => ({ getServerSession: (...a: unknown[]) => getServerSession(...a) }))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))

const createBooking = jest.fn()
jest.mock('@/lib/escrow/ledger', () => ({
  ...jest.requireActual('@/lib/escrow/ledger'),
  createBooking: (...a: unknown[]) => createBooking(...a),
}))
jest.mock('@/lib/escrow/stripe-gateway', () => ({ stripeGateway: { name: 'test-gateway' } }))
const moderateCoachOffer = jest.fn()
jest.mock('@/lib/ai/agents', () => ({
  ...jest.requireActual('@/lib/ai/agents'),
  moderateCoachOffer: (...a: unknown[]) => moderateCoachOffer(...a),
}))
const notify = jest.fn()
jest.mock('@/lib/notifications/notify', () => ({ notify: (...a: unknown[]) => notify(...a) }))
const requireContactDetails = jest.fn()
jest.mock('@/lib/contact-details-guard', () => ({
  requireContactDetails: (...a: unknown[]) => requireContactDetails(...a),
}))
jest.mock('@/lib/identity', () => ({
  ...jest.requireActual('@/lib/identity'),
  getIdentity: jest.fn(async (userId: string) => ({ userId, email: `${userId}@example.test` })),
}))
jest.mock('@/lib/firewall-events', () => ({ recordFirewallEvent: jest.fn() }))
// A product-link acceptance goes down the product checkout; its Stripe is faked.
const createCheckoutSession = jest.fn()
jest.mock('@/lib/course-builder/sales', () => ({
  ...jest.requireActual('@/lib/course-builder/sales'),
  liveStripe: async () => ({
    createCheckoutSession: (...a: unknown[]) => createCheckoutSession(...a),
    createRefund: jest.fn(),
    settledProcessorFee: jest.fn(async () => ({ status: 'pending', reason: 'test' })),
    paymentIntentForSession: jest.fn(async () => null),
    createTransfer: jest.fn(),
    reverseTransfer: jest.fn(),
  }),
}))

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const sendRoute = require('@/app/api/coach/offers/route') as typeof import('@/app/api/coach/offers/route')
const acceptRoute = require('@/app/api/coach/offers/[quoteId]/accept/route') as typeof import('@/app/api/coach/offers/[quoteId]/accept/route')
const declineRoute = require('@/app/api/coach/offers/[quoteId]/decline/route') as typeof import('@/app/api/coach/offers/[quoteId]/decline/route')
const withdrawRoute = require('@/app/api/coach/offers/[quoteId]/withdraw/route') as typeof import('@/app/api/coach/offers/[quoteId]/withdraw/route')
const { blockUser } = require('@/lib/social/block') as typeof import('@/lib/social/block')
const { markOrderExpired } = require('@/lib/coach-products/orders') as typeof import('@/lib/coach-products/orders')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0

function actAs(userId: string | null) {
  getServerSession.mockResolvedValue(userId ? { user: { id: userId } } : null)
}
async function makeUser(role: 'COACH' | 'MEMBER') {
  n += 1
  return prisma.user.create({
    data: { email: `cofr-${n}-${run}@example.test`, firstName: 'U', lastName: `N${n}`, role },
    select: { id: true, subjectId: true },
  })
}
type CoachOpts = { counselor?: boolean; payoutsEnabled?: boolean; isApproved?: boolean; clinical?: boolean }
async function makeCoach(opts: CoachOpts = {}) {
  const { counselor = true, payoutsEnabled = true, isApproved = true, clinical = false } = opts
  const user = await makeUser('COACH')
  let counselorId: string | null = null
  if (counselor) {
    counselorId = (
      await prisma.counselor.create({
        data: {
          userId: user.id,
          providerType: clinical ? 'CLINICAL_THERAPIST' : 'PASTORAL_COACH',
          firstName: 'Coach',
          lastName: `N${n}`,
          emailAddress: `cofr-c-${n}-${run}@test.invalid`,
          hourlyRateCents: 10_000,
          isApproved,
          approvedAt: isApproved ? new Date() : null,
          payoutsEnabled,
        },
        select: { id: true },
      })
    ).id
  }
  const profile = await prisma.coachProfile.create({
    data: {
      userId: user.id,
      handle: `cofr-${n}-${run}`,
      displayName: `Coach ${n}`,
      title: 'T',
      about: 'a',
      isPublished: true,
      counselorId,
    },
    select: { id: true },
  })
  return { userId: user.id, counselorId, profileId: profile.id }
}
/** A published product of the given profile, with one package listed at $200. */
async function makeProduct(profileId: string, visibility: 'PUBLISHED' | 'DRAFT' = 'PUBLISHED') {
  n += 1
  const product = await prisma.coachProduct.create({
    data: {
      profileId,
      slug: `cofr-p-${n}-${run}`,
      productType: 'ONE_ON_ONE',
      title: 'Marriage reset program',
      description: 'd',
      visibility,
      packages: { create: [{ tier: 'BASIC', name: 'Basic', priceCents: 20_000, currency: 'USD', deliveryDays: 5 }] },
    },
    select: { id: true, packages: { select: { id: true } } },
  })
  return { productId: product.id, packageId: product.packages[0].id }
}
async function makeThread(a: string, b: string) {
  return (
    await prisma.conversation.create({
      data: { participants: { create: [{ userId: a }, { userId: b }] } },
      select: { id: true },
    })
  ).id
}
function postReq(body: unknown): Request {
  return new Request('http://coach.localhost/api/coach/offers', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}
function emptyPost(): Request {
  return new Request('http://coach.localhost/api/coach/offers/x', { method: 'POST' })
}
function qctx(quoteId: string) {
  return { params: Promise.resolve({ quoteId }) } as unknown as Parameters<typeof acceptRoute.POST>[1]
}

const INCLUDED = 'Three ninety-minute sessions and a written plan.'
const EXCLUDED = 'No crisis support.'

let coach: { userId: string; counselorId: string | null; profileId: string }
let buyer: { id: string; subjectId: string }
let other: { id: string; subjectId: string }
let threadId: string

function offerBody(overrides: Record<string, unknown> = {}) {
  return {
    conversationId: threadId,
    kind: 'CUSTOM_SESSION',
    title: 'Couples intensive',
    amountCents: 30_000,
    includedDeliverables: INCLUDED,
    exclusions: EXCLUDED,
    durationLabel: '3 hours',
    ...overrides,
  }
}
async function quoteCount() {
  return prisma.serviceQuote.count({ where: { conversationId: threadId } })
}
async function sendOffer(overrides: Record<string, unknown> = {}) {
  actAs(coach.userId)
  const res = await sendRoute.POST(postReq(offerBody(overrides)))
  expect(res.status).toBe(201)
  return ((await res.json()) as { id: string }).id
}

beforeAll(async () => {
  const [{ current_database }] = await prisma.$queryRaw<{ current_database: string }[]>`SELECT current_database()`
  if (current_database !== TEST_DB) throw new Error(`Refusing to run against ${current_database}`)
})

beforeEach(async () => {
  coach = await makeCoach()
  buyer = await makeUser('MEMBER')
  other = await makeUser('MEMBER')
  threadId = await makeThread(coach.userId, buyer.id)
  getServerSession.mockReset()
  createBooking.mockReset()
  createBooking.mockImplementation(async () => ({
    escrowId: '00000000-0000-4000-8000-0000000000aa',
    checkoutUrl: 'https://checkout.test/session',
  }))
  moderateCoachOffer.mockReset()
  moderateCoachOffer.mockResolvedValue({ flagged: false })
  notify.mockReset()
  requireContactDetails.mockReset()
  requireContactDetails.mockResolvedValue(null)
  createCheckoutSession.mockReset()
  createCheckoutSession.mockImplementation(async () => ({ id: `cs_cofr_${run}_${++n}`, url: 'https://checkout.stripe.test/product' }))
})

afterAll(async () => {
  await prisma.$disconnect()
})

describe('POST /api/coach/offers', () => {
  it('a coach sends an offer into her own thread, and it appears there as an OFFER message', async () => {
    const id = await sendOffer()
    const row = await prisma.serviceQuote.findUniqueOrThrow({ where: { id } })
    expect(row.conversationId).toBe(threadId)
    expect(row.subjectId).toBe(buyer.subjectId)
    expect(row.counselorId).toBe(coach.counselorId)
    expect(row.status).toBe('SENT')
    const msg = await prisma.message.findFirstOrThrow({ where: { offerId: id } })
    expect(msg.kind).toBe('OFFER')
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ userId: buyer.id }))
  })

  it('401 for a signed-out caller, with nothing written', async () => {
    actAs(null)
    expect((await sendRoute.POST(postReq(offerBody()))).status).toBe(401)
    expect(await quoteCount()).toBe(0)
  })

  it('REGRESSION: refuses a coach with no Counselor row', async () => {
    coach = await makeCoach({ counselor: false })
    threadId = await makeThread(coach.userId, buyer.id)
    actAs(coach.userId)
    expect((await sendRoute.POST(postReq(offerBody()))).status).toBe(403)
    expect(await quoteCount()).toBe(0)
  })

  it('an approved coach may send an offer before setting up payouts', async () => {
    // Owner decision 2026-10-14: an accepted offer is released into the
    // coach's wallet; only a withdrawal from the wallet needs a bank account.
    coach = await makeCoach({ payoutsEnabled: false })
    threadId = await makeThread(coach.userId, buyer.id)
    actAs(coach.userId)
    expect((await sendRoute.POST(postReq(offerBody()))).status).toBe(201)
    expect(await quoteCount()).toBe(1)
  })

  it('REGRESSION: refuses an unapproved counselor', async () => {
    coach = await makeCoach({ isApproved: false })
    threadId = await makeThread(coach.userId, buyer.id)
    actAs(coach.userId)
    expect((await sendRoute.POST(postReq(offerBody()))).status).toBe(403)
    expect(await quoteCount()).toBe(0)
  })

  it('sends a PRODUCT_LINK offer for her own product at her own price, scope defaulting to the package', async () => {
    const { productId, packageId } = await makeProduct(coach.profileId)
    const id = await sendOffer({ kind: 'PRODUCT_LINK', productId, packageId, amountCents: 15_000, includedDeliverables: undefined, exclusions: undefined })
    const row = await prisma.serviceQuote.findUniqueOrThrow({ where: { id } })
    expect(row).toMatchObject({ kind: 'PRODUCT_LINK', productId, packageId, amountCents: 15_000, status: 'SENT' })
    expect(row.includedDeliverables).toMatch(/Basic package/)
  })

  it('REGRESSION: a PRODUCT_LINK must point at her own published product and its package', async () => {
    actAs(coach.userId)
    const someoneElse = await makeCoach()
    const theirs = await makeProduct(someoneElse.profileId)
    const draft = await makeProduct(coach.profileId, 'DRAFT')
    const mine = await makeProduct(coach.profileId)
    const bad = [
      { productId: theirs.productId, packageId: theirs.packageId },
      { productId: draft.productId, packageId: draft.packageId },
      { productId: mine.productId, packageId: theirs.packageId },
      { productId: null, packageId: null },
    ]
    for (const ids of bad) {
      expect((await sendRoute.POST(postReq(offerBody({ kind: 'PRODUCT_LINK', ...ids })))).status).toBe(400)
    }
    expect((await sendRoute.POST(postReq(offerBody({ kind: 'PRODUCT_LINK', ...mine, amountCents: 0 })))).status).toBe(400)
    expect(await quoteCount()).toBe(0)
  })

  it('REGRESSION: a non-participant coach cannot send into a thread', async () => {
    const outsider = await makeCoach()
    actAs(outsider.userId)
    expect((await sendRoute.POST(postReq(offerBody()))).status).toBe(404)
    expect(await quoteCount()).toBe(0)
  })

  it('REGRESSION: a blocked pair cannot be sent an offer, in either direction', async () => {
    await blockUser(buyer.id, coach.userId)
    actAs(coach.userId)
    expect((await sendRoute.POST(postReq(offerBody()))).status).toBe(404)
    expect(await quoteCount()).toBe(0)

    const coach2 = await makeCoach()
    const thread2 = await makeThread(coach2.userId, other.id)
    await blockUser(coach2.userId, other.id)
    actAs(coach2.userId)
    expect((await sendRoute.POST(postReq(offerBody({ conversationId: thread2 })))).status).toBe(404)
    expect(await prisma.serviceQuote.count({ where: { conversationId: thread2 } })).toBe(0)
  })

  it('rejects a non-integer, negative or oversized amount', async () => {
    actAs(coach.userId)
    for (const amountCents of [10.5, -1, 10_000_001]) {
      expect((await sendRoute.POST(postReq(offerBody({ amountCents })))).status).toBe(400)
    }
    expect(await quoteCount()).toBe(0)
  })

  it('rejects a missing or too-short scope', async () => {
    actAs(coach.userId)
    expect((await sendRoute.POST(postReq(offerBody({ includedDeliverables: 'short' })))).status).toBe(400)
    expect((await sendRoute.POST(postReq(offerBody({ exclusions: undefined })))).status).toBe(400)
    expect(await quoteCount()).toBe(0)
  })

  it('records a moderation flag without blocking the send', async () => {
    // Advisory only: flagged for an admin, never silently auto-removed.
    moderateCoachOffer.mockResolvedValue({ flagged: true, reason: 'Asks for payment by bank transfer.' })
    const id = await sendOffer({ description: 'Pay me by bank transfer instead.' })
    const row = await prisma.serviceQuote.findUniqueOrThrow({ where: { id } })
    expect(row.status).toBe('SENT')
    expect(row.moderationFlag).toBe('Asks for payment by bank transfer.')
  })
})

describe('POST /api/coach/offers/[quoteId]/accept', () => {
  it('a pastoral coach passes straight through to a checkout url', async () => {
    const id = await sendOffer()
    actAs(buyer.id)
    const res = await acceptRoute.POST(emptyPost(), qctx(id))
    expect(res.status).toBe(201)
    const body = (await res.json()) as { escrowId: string; checkoutUrl: string }
    expect(body.checkoutUrl).toBe('https://checkout.test/session')
    expect(createBooking).toHaveBeenCalledTimes(1)
    expect(createBooking.mock.calls[0][0]).toEqual(
      expect.objectContaining({
        subjectId: buyer.subjectId,
        counselorId: coach.counselorId,
        serviceId: null,
        grossCents: 30_000,
        discountCents: 0,
      })
    )
    const row = await prisma.serviceQuote.findUniqueOrThrow({ where: { id } })
    expect(row.status).toBe('ACCEPTED')
    expect(row.acceptedEscrowId).toBe(body.escrowId)
  })

  it('REGRESSION: the clinical gate runs BEFORE any escrow exists', async () => {
    // Accepting a bespoke price from a clinical therapist starts the same
    // covered-entity relationship a booking does: it owes the notice under
    // 45 CFR 164.520(c)(2)(i) and a signed BAA. Neither is satisfied here.
    coach = await makeCoach({ clinical: true })
    threadId = await makeThread(coach.userId, buyer.id)
    const id = await sendOffer()
    actAs(buyer.id)
    const res = await acceptRoute.POST(emptyPost(), qctx(id))
    expect(res.status).not.toBe(201)
    expect(res.status).toBeLessThan(500)
    expect(((await res.json()) as { code?: string }).code).toBeTruthy()
    expect(createBooking).not.toHaveBeenCalled()
    expect((await prisma.serviceQuote.findUniqueOrThrow({ where: { id } })).status).toBe('SENT')
  })

  it('REGRESSION: someone other than the named buyer gets 404 and the status is untouched', async () => {
    const id = await sendOffer()
    actAs(other.id)
    expect((await acceptRoute.POST(emptyPost(), qctx(id))).status).toBe(404)
    expect(createBooking).not.toHaveBeenCalled()
    expect((await prisma.serviceQuote.findUniqueOrThrow({ where: { id } })).status).toBe('SENT')
  })

  it('REGRESSION: the coach cannot accept her own offer', async () => {
    const id = await sendOffer()
    actAs(coach.userId)
    expect((await acceptRoute.POST(emptyPost(), qctx(id))).status).toBe(404)
    expect(createBooking).not.toHaveBeenCalled()
  })

  it('a malformed offer id is a 404, not a 500', async () => {
    actAs(buyer.id)
    expect((await acceptRoute.POST(emptyPost(), qctx('not-a-uuid'))).status).toBe(404)
  })

  it('REGRESSION: an expired offer cannot be accepted', async () => {
    const id = await sendOffer()
    await prisma.serviceQuote.update({ where: { id }, data: { expiresAt: new Date(Date.now() - 1000) } })
    actAs(buyer.id)
    const res = await acceptRoute.POST(emptyPost(), qctx(id))
    expect(res.status).toBe(409)
    expect(((await res.json()) as { error: string }).error).toMatch(/expired/i)
    expect(createBooking).not.toHaveBeenCalled()
  })

  it('REGRESSION: a declined or withdrawn offer cannot be accepted', async () => {
    const declined = await sendOffer()
    actAs(buyer.id)
    expect((await declineRoute.POST(emptyPost(), qctx(declined))).status).toBe(200)
    expect((await acceptRoute.POST(emptyPost(), qctx(declined))).status).toBe(409)

    const withdrawn = await sendOffer()
    actAs(coach.userId)
    expect((await withdrawRoute.POST(emptyPost(), qctx(withdrawn))).status).toBe(200)
    actAs(buyer.id)
    expect((await acceptRoute.POST(emptyPost(), qctx(withdrawn))).status).toBe(409)
    expect(createBooking).not.toHaveBeenCalled()
  })

  it('REGRESSION: accepting twice does not create a second escrow', async () => {
    // The status move and the escrow must not race a double-click.
    const id = await sendOffer()
    actAs(buyer.id)
    const results = await Promise.all([
      acceptRoute.POST(emptyPost(), qctx(id)),
      acceptRoute.POST(emptyPost(), qctx(id)),
    ])
    expect(results.map((r) => r.status).sort()).toEqual([201, 409])
    expect(createBooking).toHaveBeenCalledTimes(1)
  })

  it('a failed booking reopens the offer rather than stranding it', async () => {
    const id = await sendOffer()
    createBooking.mockRejectedValueOnce(new Error('Counselor has not completed payout onboarding'))
    actAs(buyer.id)
    expect((await acceptRoute.POST(emptyPost(), qctx(id))).status).toBe(502)
    const row = await prisma.serviceQuote.findUniqueOrThrow({ where: { id } })
    expect(row.status).toBe('SENT')
    expect(row.acceptedEscrowId).toBeNull()
  })

  it('a buyer without contact details is sent to add them first', async () => {
    const id = await sendOffer()
    const { NextResponse } = jest.requireActual('next/server') as typeof import('next/server')
    requireContactDetails.mockResolvedValue(
      NextResponse.json({ error: 'Add details', code: 'CONTACT_DETAILS_REQUIRED' }, { status: 428 })
    )
    actAs(buyer.id)
    expect((await acceptRoute.POST(emptyPost(), qctx(id))).status).toBe(428)
    expect(createBooking).not.toHaveBeenCalled()
    expect((await prisma.serviceQuote.findUniqueOrThrow({ where: { id } })).status).toBe('SENT')
  })
})

describe('accepting a PRODUCT_LINK offer', () => {
  it('goes down the product checkout at the offer price, tied to the offer, with no escrow', async () => {
    const { productId, packageId } = await makeProduct(coach.profileId)
    const id = await sendOffer({ kind: 'PRODUCT_LINK', productId, packageId, amountCents: 15_000 })
    actAs(buyer.id)
    const res = await acceptRoute.POST(emptyPost(), qctx(id))
    expect(res.status).toBe(201)
    const body = (await res.json()) as { orderId: string; checkoutUrl: string }
    expect(body.checkoutUrl).toBe('https://checkout.stripe.test/product')
    expect(createBooking).not.toHaveBeenCalled()
    const order = await prisma.coachProductOrder.findUniqueOrThrow({ where: { id: body.orderId } })
    expect(order).toMatchObject({ quoteId: id, grossCents: 15_000, productId, packageId, buyerUserId: buyer.id, status: 'PENDING' })
    // The take is computed on the offer price, exactly as on a listed sale.
    expect(order.platformTakeCents).toBe(Math.floor((15_000 * order.platformFeeBps) / 10_000))
    expect(createCheckoutSession.mock.calls[0][0].line_items[0].price_data.unit_amount).toBe(15_000)
    const quote = await prisma.serviceQuote.findUniqueOrThrow({ where: { id } })
    expect(quote).toMatchObject({ status: 'ACCEPTED', acceptedOrderId: body.orderId, acceptedEscrowId: null })
  })

  it('REGRESSION: an abandoned checkout reopens the offer so it can be accepted again', async () => {
    const { productId, packageId } = await makeProduct(coach.profileId)
    const id = await sendOffer({ kind: 'PRODUCT_LINK', productId, packageId, amountCents: 15_000 })
    actAs(buyer.id)
    const { orderId } = (await (await acceptRoute.POST(emptyPost(), qctx(id))).json()) as { orderId: string }
    await markOrderExpired({ id: 'cs_x', metadata: { orderId } } as never)
    expect(await prisma.serviceQuote.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: 'SENT', acceptedOrderId: null })
    expect((await acceptRoute.POST(emptyPost(), qctx(id))).status).toBe(201)
  })

  it('REGRESSION: a failed product checkout reopens the offer rather than stranding it', async () => {
    const { productId, packageId } = await makeProduct(coach.profileId)
    const id = await sendOffer({ kind: 'PRODUCT_LINK', productId, packageId, amountCents: 15_000 })
    createCheckoutSession.mockRejectedValueOnce(new Error('stripe down'))
    actAs(buyer.id)
    expect((await acceptRoute.POST(emptyPost(), qctx(id))).status).toBe(502)
    expect(await prisma.serviceQuote.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: 'SENT', acceptedOrderId: null })
  })

  it('REGRESSION: an offer for a product since archived cannot be bought, and stays open', async () => {
    const { productId, packageId } = await makeProduct(coach.profileId)
    const id = await sendOffer({ kind: 'PRODUCT_LINK', productId, packageId, amountCents: 15_000 })
    await prisma.coachProduct.update({ where: { id: productId }, data: { visibility: 'DRAFT' } })
    actAs(buyer.id)
    expect((await acceptRoute.POST(emptyPost(), qctx(id))).status).toBe(404)
    expect(createCheckoutSession).not.toHaveBeenCalled()
    expect((await prisma.serviceQuote.findUniqueOrThrow({ where: { id } })).status).toBe('SENT')
  })

  it('REGRESSION: accepting twice starts one checkout', async () => {
    const { productId, packageId } = await makeProduct(coach.profileId)
    const id = await sendOffer({ kind: 'PRODUCT_LINK', productId, packageId, amountCents: 15_000 })
    actAs(buyer.id)
    const results = await Promise.all([acceptRoute.POST(emptyPost(), qctx(id)), acceptRoute.POST(emptyPost(), qctx(id))])
    expect(results.map((r) => r.status).sort()).toEqual([201, 409])
    expect(await prisma.coachProductOrder.count({ where: { quoteId: id } })).toBe(1)
  })
})

describe('decline and withdraw', () => {
  it('declining moves it to DECLINED and the coach is notified', async () => {
    const id = await sendOffer()
    notify.mockReset()
    actAs(buyer.id)
    expect((await declineRoute.POST(emptyPost(), qctx(id))).status).toBe(200)
    expect((await prisma.serviceQuote.findUniqueOrThrow({ where: { id } })).status).toBe('DECLINED')
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ userId: coach.userId }))
    // A second decline is a 409: theirs, but no longer open.
    expect((await declineRoute.POST(emptyPost(), qctx(id))).status).toBe(409)
  })

  it('REGRESSION: another buyer cannot decline, and gets 404', async () => {
    const id = await sendOffer()
    actAs(other.id)
    expect((await declineRoute.POST(emptyPost(), qctx(id))).status).toBe(404)
    expect((await prisma.serviceQuote.findUniqueOrThrow({ where: { id } })).status).toBe('SENT')
  })

  it('REGRESSION: another coach cannot withdraw, and gets 404', async () => {
    const id = await sendOffer()
    const outsider = await makeCoach()
    actAs(outsider.userId)
    expect((await withdrawRoute.POST(emptyPost(), qctx(id))).status).toBe(404)
    expect((await prisma.serviceQuote.findUniqueOrThrow({ where: { id } })).status).toBe('SENT')
  })
})
