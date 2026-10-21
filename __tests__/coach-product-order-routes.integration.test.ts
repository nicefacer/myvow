/**
 * @jest-environment node
 */

/**
 * The coach-product order routes against a real database, session mocked and
 * Stripe faked. Pins the order of the checkout gates (nothing written before
 * any of them refuses), owner scoping on the delivery route (404, never 403),
 * the admin-only refund and the cron's bearer check. The clinical gate is REAL.
 * Run `npm run test:db:reset` first.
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
process.env.NEXT_PUBLIC_APP_URL = 'https://myvow.test'

const getServerSession = jest.fn()
jest.mock('next-auth', () => ({ getServerSession: (...a: unknown[]) => getServerSession(...a) }))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))
jest.mock('@/lib/notifications/notify', () => ({ notify: jest.fn() }))
jest.mock('@/lib/firewall-events', () => ({ recordFirewallEvent: jest.fn() }))
const requireContactDetails = jest.fn()
jest.mock('@/lib/contact-details-guard', () => ({
  requireContactDetails: (...a: unknown[]) => requireContactDetails(...a),
}))
jest.mock('@/lib/identity', () => ({
  ...jest.requireActual('@/lib/identity'),
  getIdentity: jest.fn(async (userId: string) => ({ userId, email: `${userId}@example.test` })),
}))
const createCheckoutSession = jest.fn()
const createRefund = jest.fn()
jest.mock('@/lib/course-builder/sales', () => ({
  ...jest.requireActual('@/lib/course-builder/sales'),
  liveStripe: async () => ({
    createCheckoutSession: (...a: unknown[]) => createCheckoutSession(...a),
    createRefund: (...a: unknown[]) => createRefund(...a),
    settledProcessorFee: jest.fn(async () => ({ status: 'pending', reason: 'test' })),
    reverseTransfer: jest.fn(),
  }),
}))

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const checkoutRoute = require('@/app/api/coach/products/[productId]/checkout/route') as typeof import('@/app/api/coach/products/[productId]/checkout/route')
const orderRoute = require('@/app/api/coach/product-orders/[orderId]/route') as typeof import('@/app/api/coach/product-orders/[orderId]/route')
const refundRoute = require('@/app/api/admin/coach-product-orders/[orderId]/refund/route') as typeof import('@/app/api/admin/coach-product-orders/[orderId]/refund/route')
const cronRoute = require('@/app/api/cron/coach-product-payouts/route') as typeof import('@/app/api/cron/coach-product-payouts/route')
const { markOrderPaid } = require('@/lib/coach-products/orders') as typeof import('@/lib/coach-products/orders')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0
const PRICE = 20_000

function actAs(userId: string | null) {
  getServerSession.mockResolvedValue(userId ? { user: { id: userId } } : null)
}
async function makeUser(role: 'MEMBER' | 'COACH' | 'ADMIN' = 'MEMBER') {
  n += 1
  return (
    await prisma.user.create({
      data: { email: `cpor-${n}-${run}@example.test`, firstName: 'U', lastName: `N${n}`, role },
      select: { id: true },
    })
  ).id
}
async function makeProduct(opts: { clinical?: boolean; payoutsEnabled?: boolean } = {}) {
  const coachUserId = await makeUser('COACH')
  n += 1
  const counselor = await prisma.counselor.create({
    data: {
      userId: coachUserId,
      providerType: opts.clinical ? 'CLINICAL_THERAPIST' : 'PASTORAL_COACH',
      firstName: 'C',
      lastName: `N${n}`,
      emailAddress: `cpor-c-${n}-${run}@test.invalid`,
      hourlyRateCents: 10_000,
      isApproved: true,
      approvedAt: new Date(),
      payoutsEnabled: opts.payoutsEnabled ?? true,
      stripeConnectAccountId: `acct_${run}_${n}`,
    },
    select: { id: true },
  })
  const profile = await prisma.coachProfile.create({
    data: { userId: coachUserId, handle: `cpor-${n}-${run}`, displayName: 'C', title: 'T', about: 'a', isPublished: true, counselorId: counselor.id },
    select: { id: true },
  })
  const product = await prisma.coachProduct.create({
    data: {
      profileId: profile.id,
      slug: `p-${n}-${run}`,
      productType: 'ONE_ON_ONE',
      title: 'Session',
      description: 'd',
      visibility: 'PUBLISHED',
      packages: { create: [{ tier: 'BASIC', name: 'Basic', priceCents: PRICE, deliveryDays: 3 }] },
    },
    select: { id: true, packages: { select: { id: true } } },
  })
  return { coachUserId, counselorId: counselor.id, productId: product.id, packageId: product.packages[0].id }
}
function post(body?: unknown, headers: Record<string, string> = {}) {
  return new Request('http://localhost/api/x', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
}
const pctx = (productId: string) => ({ params: Promise.resolve({ productId }) }) as never
const octx = (orderId: string) => ({ params: Promise.resolve({ orderId }) }) as never
const orderCount = (productId: string) => prisma.coachProductOrder.count({ where: { productId } })

let buyerId: string
let p: Awaited<ReturnType<typeof makeProduct>>

beforeAll(async () => {
  const [{ current_database }] = await prisma.$queryRaw<{ current_database: string }[]>`SELECT current_database()`
  if (current_database !== TEST_DB) throw new Error(`Refusing to run against ${current_database}`)
})

beforeEach(async () => {
  getServerSession.mockReset()
  requireContactDetails.mockReset()
  requireContactDetails.mockResolvedValue(null)
  createCheckoutSession.mockReset()
  createCheckoutSession.mockImplementation(async () => ({ id: `cs_${run}_${++n}`, url: 'https://checkout.stripe.test/c' }))
  createRefund.mockReset()
  createRefund.mockImplementation(async () => ({ id: `re_${run}_${++n}` }))
  buyerId = await makeUser()
  p = await makeProduct()
})

afterAll(async () => {
  await prisma.$disconnect()
})

async function buy(): Promise<string> {
  actAs(buyerId)
  const res = await checkoutRoute.POST(post({ packageId: p.packageId }), pctx(p.productId))
  expect(res.status).toBe(201)
  return ((await res.json()) as { orderId: string }).orderId
}
async function pay(orderId: string) {
  const row = await prisma.coachProductOrder.findUniqueOrThrow({ where: { id: orderId } })
  await markOrderPaid({
    id: row.stripeCheckoutSessionId!,
    metadata: { orderId },
    amount_subtotal: PRICE,
    amount_total: PRICE,
    total_details: { amount_tax: 0 },
    currency: 'usd',
    payment_status: 'paid',
    payment_intent: `pi_${orderId}`,
  } as never)
}

describe('POST /api/coach/products/[productId]/checkout', () => {
  it('a member buys a package and is sent to checkout', async () => {
    actAs(buyerId)
    const res = await checkoutRoute.POST(post({ packageId: p.packageId }), pctx(p.productId))
    expect(res.status).toBe(201)
    expect(((await res.json()) as { checkoutUrl: string }).checkoutUrl).toBe('https://checkout.stripe.test/c')
    expect(await orderCount(p.productId)).toBe(1)
  })

  it('401 signed out, nothing written', async () => {
    actAs(null)
    expect((await checkoutRoute.POST(post({ packageId: p.packageId }), pctx(p.productId))).status).toBe(401)
    expect(await orderCount(p.productId)).toBe(0)
  })

  it('REGRESSION: refuses when the coach has no MyVow account to credit, nothing written', async () => {
    // A payout (bank) account is not needed to sell (owner decision
    // 2026-10-14); an account for the wallet the order is released into is.
    const unpaid = await makeProduct({ payoutsEnabled: false })
    await prisma.counselor.update({ where: { id: unpaid.counselorId }, data: { userId: null } })
    actAs(buyerId)
    expect((await checkoutRoute.POST(post({ packageId: unpaid.packageId }), pctx(unpaid.productId))).status).toBe(409)
    expect(await orderCount(unpaid.productId)).toBe(0)
    expect(createCheckoutSession).not.toHaveBeenCalled()
  })

  it('REGRESSION: the clinical gate refuses before any order exists', async () => {
    const clinical = await makeProduct({ clinical: true })
    actAs(buyerId)
    const res = await checkoutRoute.POST(post({ packageId: clinical.packageId }), pctx(clinical.productId))
    expect(res.status).toBeGreaterThanOrEqual(400)
    expect(res.status).toBeLessThan(500)
    expect(((await res.json()) as { code?: string }).code).toBeTruthy()
    expect(await orderCount(clinical.productId)).toBe(0)
    expect(createCheckoutSession).not.toHaveBeenCalled()
  })

  it('a buyer without contact details is sent to add them, nothing written', async () => {
    const { NextResponse } = jest.requireActual('next/server') as typeof import('next/server')
    requireContactDetails.mockResolvedValue(NextResponse.json({ error: 'x', code: 'CONTACT_DETAILS_REQUIRED' }, { status: 428 }))
    actAs(buyerId)
    expect((await checkoutRoute.POST(post({ packageId: p.packageId }), pctx(p.productId))).status).toBe(428)
    expect(await orderCount(p.productId)).toBe(0)
  })

  it('the coach cannot buy her own product; an unknown package is a 404', async () => {
    actAs(p.coachUserId)
    expect((await checkoutRoute.POST(post({ packageId: p.packageId }), pctx(p.productId))).status).toBe(400)
    actAs(buyerId)
    expect((await checkoutRoute.POST(post({ packageId: 'nope' }), pctx(p.productId))).status).toBe(404)
    expect(await orderCount(p.productId)).toBe(0)
  })
})

describe('POST /api/coach/product-orders/[orderId]', () => {
  it('the coach starts and delivers, the buyer accepts', async () => {
    const id = await buy()
    await pay(id)
    actAs(p.coachUserId)
    expect((await orderRoute.POST(post({ action: 'start' }), octx(id))).status).toBe(200)
    expect((await orderRoute.POST(post({ action: 'deliver' }), octx(id))).status).toBe(200)
    actAs(buyerId)
    expect((await orderRoute.POST(post({ action: 'accept' }), octx(id))).status).toBe(200)
    expect((await prisma.coachProductOrder.findUniqueOrThrow({ where: { id } })).status).toBe('ACCEPTED')
  })

  it('REGRESSION: another person gets 404; the owner in the wrong state gets 409', async () => {
    const id = await buy()
    await pay(id)
    const stranger = await makeUser()
    actAs(stranger)
    expect((await orderRoute.POST(post({ action: 'accept' }), octx(id))).status).toBe(404)
    expect((await orderRoute.POST(post({ action: 'start' }), octx(id))).status).toBe(404)
    // The buyer cannot do the coach's move: she has no counselor row, so 404.
    actAs(buyerId)
    expect((await orderRoute.POST(post({ action: 'start' }), octx(id))).status).toBe(404)
    expect((await orderRoute.POST(post({ action: 'accept' }), octx(id))).status).toBe(409)
    expect((await prisma.coachProductOrder.findUniqueOrThrow({ where: { id } })).status).toBe('PAID')
  })

  it('rejects an unknown action', async () => {
    actAs(buyerId)
    expect((await orderRoute.POST(post({ action: 'refund' }), octx('x'))).status).toBe(400)
  })
})

describe('refund and cron', () => {
  it('REGRESSION: only an administrator can refund', async () => {
    const id = await buy()
    await pay(id)
    actAs(buyerId)
    expect((await refundRoute.POST(post(), octx(id))).status).toBe(403)
    actAs(p.coachUserId)
    expect((await refundRoute.POST(post(), octx(id))).status).toBe(403)
    expect(createRefund).not.toHaveBeenCalled()
    actAs(await makeUser('ADMIN'))
    expect((await refundRoute.POST(post(), octx(id))).status).toBe(200)
    expect((await prisma.coachProductOrder.findUniqueOrThrow({ where: { id } })).status).toBe('REFUNDED')
  })

  it('the cron refuses a call without the bearer secret', async () => {
    process.env.CRON_SECRET = 'test-secret'
    expect((await cronRoute.POST(post())).status).toBe(401)
    const ok = await cronRoute.POST(post(undefined, { authorization: 'Bearer test-secret' }))
    expect(ok.status).toBe(200)
    // Both sweeps, reported separately: product orders and -- since the course
    // cron was retired -- paid course sales released into the wallet. The
    // assertion used to expect a TOP-LEVEL `examined`, which this route has
    // never returned: when the course sweep was folded in, the response became
    // { products, courses } and only half the expectation followed it. A
    // sweep that threw reports { failed: true } instead of its counts, which
    // is why each side is checked for its own `examined`.
    expect(await ok.json()).toEqual({
      products: expect.objectContaining({ examined: expect.any(Number) }),
      courses: expect.objectContaining({ examined: expect.any(Number) }),
    })
  })
})
