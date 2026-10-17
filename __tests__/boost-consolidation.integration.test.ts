/**
 * @jest-environment node
 */

/**
 * Spec 6.4 against a real database: one BoostPricing table priced per
 * (content type, placement) feeds BOTH rails; a boost is refused with no
 * active price; the amount and days are frozen at checkout; the wallet route's
 * free "CARD" branch grants nothing; a coach boost expires on its own; and the
 * directory leads each view with the boosts bought for it, never by price.
 * Stripe is faked. Run `npm run test:db:reset` first.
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
const createOneTimeCheckout = jest.fn()
jest.mock('@/lib/stripe', () => ({
  ...jest.requireActual('@/lib/stripe'),
  createOneTimeCheckout: (...a: unknown[]) => createOneTimeCheckout(...a),
}))

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const checkoutRoute = require('@/app/api/checkout/route') as typeof import('@/app/api/checkout/route')
const walletRoute = require('@/app/api/boost/payment/route') as typeof import('@/app/api/boost/payment/route')
const adminRoute = require('@/app/api/admin/boost-pricing/route') as typeof import('@/app/api/admin/boost-pricing/route')
const { handleCheckoutCompleted } = require('@/lib/stripe-checkout') as typeof import('@/lib/stripe-checkout')
const { sortForContext, livePlacement } = require('@/lib/coach-boost-order') as typeof import('@/lib/coach-boost-order')
const { getCoaches } = require('@/lib/coach-directory') as typeof import('@/lib/coach-directory')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0
const DAY = 86_400_000

async function makeUser(role: 'MEMBER' | 'COACH' | 'ADMIN' = 'MEMBER') {
  n += 1
  return (
    await prisma.user.create({
      data: { email: `boost-${n}-${run}@example.test`, firstName: 'U', lastName: `N${n}`, role },
      select: { id: true },
    })
  ).id
}
// The wallet rail checks ownership, so its tests need a row the caller owns.
// An events row with submittedByUserId NULL is NGO-created, not a member's.
async function makeOwnedEvent(ownerId: string) {
  n += 1
  return (
    await prisma.event.create({
      data: {
        title: `Event ${n}`,
        slug: `boost-ev-${n}-${run}`,
        description: 'd',
        eventType: 'COMMUNITY_EVENT',
        category: 'Community',
        startDate: new Date(Date.now() + DAY),
        endDate: new Date(Date.now() + 2 * DAY),
        isFree: true,
        gallery: '[]',
        status: 'PUBLISHED',
        submittedByUserId: ownerId,
      },
      select: { id: true },
    })
  ).id
}
async function makeCoachProfile(rating = 0) {
  const userId = await makeUser('COACH')
  const profile = await prisma.coachProfile.create({
    data: { userId, handle: `boost-${n}-${run}`, displayName: `Coach ${n}`, title: 'T', about: 'a', isPublished: true, ratingAverage: rating },
    select: { id: true, handle: true },
  })
  return { userId, ...profile }
}
async function approvedCoachPromotion() {
  const coach = await makeCoachProfile()
  const promo = await prisma.promotionRequest.create({
    data: { userId: coach.userId, entityType: 'COACH_PROFILE', entityId: coach.id, details: {}, status: 'APPROVED' },
    select: { id: true },
  })
  return { coach, promoId: promo.id }
}
function json(url: string, body: unknown) {
  return new Request(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': `10.1.${n}.${Math.floor(Math.random() * 250)}` },
    body: JSON.stringify(body),
  }) as never
}
const actAs = (id: string | null, role = 'MEMBER') => getServerSession.mockResolvedValue(id ? { user: { id, role, email: `${id}@x.test` } } : null)

// Prices are global, so each test prices its own pair and the suite restores.
let priced: { entityType: string; placement: 'DIRECTORY_TOP' | 'CATEGORY_TOP' | 'SEARCH_RESULTS_TOP' | 'HOMEPAGE_FEATURED' }[] = []
async function price(entityType: string, placement: (typeof priced)[number]['placement'], priceCents: number, durationDays: number, isActive = true) {
  await prisma.boostPricing.upsert({
    where: { entityType_placement: { entityType, placement } },
    create: { entityType, placement, priceCents, durationDays, isActive },
    update: { priceCents, durationDays, isActive },
  })
  priced.push({ entityType, placement })
}

beforeAll(async () => {
  const [{ current_database }] = await prisma.$queryRaw<{ current_database: string }[]>`SELECT current_database()`
  if (current_database !== TEST_DB) throw new Error(`Refusing to run against ${current_database}`)
})

beforeEach(async () => {
  getServerSession.mockReset()
  createOneTimeCheckout.mockReset()
  createOneTimeCheckout.mockResolvedValue({ url: 'https://checkout.stripe.test/boost' })
  for (const p of priced) await prisma.boostPricing.deleteMany({ where: p })
  priced = []
})

afterAll(async () => {
  for (const p of priced) await prisma.boostPricing.deleteMany({ where: p })
  await prisma.$disconnect()
})

describe('the Stripe rail (checkout type promotion)', () => {
  it('REGRESSION: refuses a placement with no active price, and charges nothing', async () => {
    const { coach, promoId } = await approvedCoachPromotion()
    actAs(coach.userId)
    const res = await checkoutRoute.POST(json('http://localhost/api/checkout', { type: 'promotion', promotionRequestId: promoId, placement: 'DIRECTORY_TOP' }))
    expect(res.status).toBe(409)
    await price('COACH_PROFILE', 'DIRECTORY_TOP', 9_900, 30, false)
    expect((await checkoutRoute.POST(json('http://localhost/api/checkout', { type: 'promotion', promotionRequestId: promoId, placement: 'DIRECTORY_TOP' }))).status).toBe(409)
    expect(createOneTimeCheckout).not.toHaveBeenCalled()
  })

  it('charges the admin price, freezes it on the request, and never names the listing', async () => {
    await price('COACH_PROFILE', 'DIRECTORY_TOP', 9_900, 30)
    const { coach, promoId } = await approvedCoachPromotion()
    actAs(coach.userId)
    const res = await checkoutRoute.POST(json('http://localhost/api/checkout', { type: 'promotion', promotionRequestId: promoId, placement: 'DIRECTORY_TOP' }))
    expect(res.status).toBe(200)
    const call = createOneTimeCheckout.mock.calls[0][0]
    expect(call.amount).toBe(99)
    expect(call.lineItemName).toBe('MyVow listing')
    expect(call.metadata).toEqual({ type: 'promotion_fee', promotionRequestId: promoId, placement: 'DIRECTORY_TOP', amountCents: '9900', boostDays: '30' })
    expect(await prisma.promotionRequest.findUniqueOrThrow({ where: { id: promoId } })).toMatchObject({ placement: 'DIRECTORY_TOP', amountCents: 9900, boostDays: 30 })

    // A later price change never rewrites what this boost cost or how long it lasts.
    await price('COACH_PROFILE', 'DIRECTORY_TOP', 20_000, 7)
    await handleCheckoutCompleted('promotion_fee', { amount_total: 9_900, metadata: call.metadata } as never)
    const live = await prisma.promotionRequest.findUniqueOrThrow({ where: { id: promoId } })
    expect(live).toMatchObject({ status: 'LIVE', amountCents: 9900, boostDays: 30 })
    const profile = await prisma.coachProfile.findUniqueOrThrow({ where: { id: coach.id } })
    expect(profile.boostPlacement).toBe('DIRECTORY_TOP')
    expect(profile.boostedUntil!.getTime()).toBeGreaterThan(Date.now() + 29 * DAY)
  })

  it('REGRESSION: a paid amount that does not match the frozen price grants nothing', async () => {
    const { coach, promoId } = await approvedCoachPromotion()
    await handleCheckoutCompleted('promotion_fee', {
      amount_total: 100,
      metadata: { type: 'promotion_fee', promotionRequestId: promoId, placement: 'DIRECTORY_TOP', amountCents: '9900', boostDays: '30' },
    } as never)
    expect((await prisma.promotionRequest.findUniqueOrThrow({ where: { id: promoId } })).status).toBe('APPROVED')
    expect((await prisma.coachProfile.findUniqueOrThrow({ where: { id: coach.id } })).boostedUntil).toBeNull()
  })
})

describe('the wallet rail (/api/boost/payment)', () => {
  it("REGRESSION: paymentMethod 'CARD' grants nothing", async () => {
    await price('BLOG_POST', 'DIRECTORY_TOP', 1_000, 7)
    const user = await makeUser()
    actAs(user)
    const res = await walletRoute.POST(json('http://localhost/api/boost/payment', { entityId: 'whatever', entityType: 'BLOG_POST', paymentMethod: 'CARD' }))
    expect(res.status).toBe(400)
    expect(((await res.json()) as { error: string }).error).toMatch(/wallet payments only/i)
  })

  it('refuses with no active price for the pair, and for unknown content before charging', async () => {
    const user = await makeUser()
    const eventId = await makeOwnedEvent(user)
    actAs(user)
    // Ownership is settled before the price is looked up, so the id here is
    // the caller's own: a stranger's id answers 404 and never reaches the 409.
    expect((await walletRoute.POST(json('http://localhost/api/boost/payment', { entityId: eventId, entityType: 'EVENT', placement: 'HOMEPAGE_FEATURED' }))).status).toBe(409)
    await price('EVENT', 'HOMEPAGE_FEATURED', 1_000, 7)
    expect((await walletRoute.POST(json('http://localhost/api/boost/payment', { entityId: 'no-such-event', entityType: 'EVENT', placement: 'HOMEPAGE_FEATURED' }))).status).toBe(404)
  })

  it('REGRESSION: a member cannot boost content that is not theirs, priced or not', async () => {
    await price('EVENT', 'HOMEPAGE_FEATURED', 1_000, 7)
    const owner = await makeUser()
    const eventId = await makeOwnedEvent(owner)
    // Funded, so what refuses the boost is the ownership rule and not an empty
    // wallet: with the rule missing this request took the money and granted it.
    const stranger = await makeUser()
    await prisma.shopSellerLedgerEntry.create({
      data: { sellerUserId: stranger, kind: 'SALE', amountCents: 5_000, walletKind: 'FIAT', availableAt: new Date(Date.now() - 1_000) },
    })
    actAs(stranger)
    const res = await walletRoute.POST(json('http://localhost/api/boost/payment', { entityId: eventId, entityType: 'EVENT', placement: 'HOMEPAGE_FEATURED' }))
    // 404, not 403: a refusal that said "not yours" would confirm the id.
    expect(res.status).toBe(404)
    expect((await prisma.event.findUniqueOrThrow({ where: { id: eventId } })).boostedUntil).toBeNull()
  })
})

describe('admin pricing (/api/admin/boost-pricing)', () => {
  it('only an admin may price, and a pair is upserted, not duplicated', async () => {
    const body = { entityType: 'GROUP', placement: 'CATEGORY_TOP', priceCents: 2_500, durationDays: 14 }
    priced.push({ entityType: 'GROUP', placement: 'CATEGORY_TOP' })
    actAs(await makeUser(), 'MEMBER')
    expect((await adminRoute.POST(json('http://localhost/api/admin/boost-pricing', body))).status).toBe(403)
    const admin = await makeUser('ADMIN')
    actAs(admin, 'ADMIN')
    expect((await adminRoute.POST(json('http://localhost/api/admin/boost-pricing', body))).status).toBe(200)
    expect((await adminRoute.POST(json('http://localhost/api/admin/boost-pricing', { ...body, priceCents: 3_000 }))).status).toBe(200)
    const rows = await prisma.boostPricing.findMany({ where: { entityType: 'GROUP', placement: 'CATEGORY_TOP' } })
    expect(rows).toHaveLength(1)
    expect(rows[0].priceCents).toBe(3_000)
    expect((await adminRoute.POST(json('http://localhost/api/admin/boost-pricing', { ...body, placement: 'SIDEBAR' }))).status).toBe(400)
  })
})

describe('directory order', () => {
  const at = (days: number) => new Date(Date.now() + days * DAY).toISOString()
  const coaches = [
    { name: 'a', boost: null },
    { name: 'b', boost: { placement: 'DIRECTORY_TOP', until: at(2) } },
    { name: 'c', boost: { placement: 'CATEGORY_TOP', until: at(9) } },
    { name: 'd', boost: { placement: 'DIRECTORY_TOP', until: at(20) } },
    { name: 'e', boost: { placement: 'DIRECTORY_TOP', until: at(-1) } },
  ]

  it('leads each view with the boosts bought for it, most recent first, else keeps order', () => {
    expect(sortForContext(coaches, 'directory').map((c) => c.name)).toEqual(['d', 'b', 'a', 'c', 'e'])
    expect(sortForContext(coaches, 'category').map((c) => c.name)).toEqual(['c', 'a', 'b', 'd', 'e'])
    expect(sortForContext(coaches, 'search').map((c) => c.name)).toEqual(['a', 'b', 'c', 'd', 'e'])
  })

  it('REGRESSION: an expired boost stops counting with no job having run', () => {
    expect(livePlacement({ placement: 'DIRECTORY_TOP', until: at(-1) })).toBeNull()
    expect(livePlacement({ placement: 'DIRECTORY_TOP', until: at(1) })).toBe('DIRECTORY_TOP')
  })

  it('REGRESSION: getCoaches lifts a live boost above a better-rated coach, and drops it once lapsed', async () => {
    const star = await makeCoachProfile(4.99)
    const boosted = await makeCoachProfile(1)
    await prisma.coachProfile.update({ where: { id: boosted.id }, data: { boostedUntil: new Date(Date.now() + DAY), boostPlacement: 'DIRECTORY_TOP' } })
    let order = (await getCoaches()).coaches.map((c) => c.handle)
    expect(order.indexOf(boosted.handle)).toBeLessThan(order.indexOf(star.handle))
    expect((await getCoaches()).coaches.find((c) => c.handle === boosted.handle)?.isBoosted).toBe(true)

    await prisma.coachProfile.update({ where: { id: boosted.id }, data: { boostedUntil: new Date(Date.now() - 1000) } })
    order = (await getCoaches()).coaches.map((c) => c.handle)
    expect(order.indexOf(boosted.handle)).toBeGreaterThan(order.indexOf(star.handle))
    expect((await getCoaches()).coaches.find((c) => c.handle === boosted.handle)?.isBoosted).toBe(false)
  })
})
