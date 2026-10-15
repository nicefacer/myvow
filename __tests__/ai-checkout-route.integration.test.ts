/**
 * @jest-environment node
 */
export {}

const TEST_DB = 'myvow_test'
function testDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}
process.env.DATABASE_URL = testDatabaseUrl()

let currentSession: any = null
jest.mock('next-auth', () => ({ getServerSession: jest.fn(async () => currentSession) }))

// The contact-details precondition is not what these suites are about.
//
// requireContactDetails gates checkout and staff onboarding on an address and
// phone being on file (src/lib/contact-details-guard.ts), which is why these
// routes started answering 428 and these assertions started reading 200/201
// against it. Mocked to "the caller may proceed", as coach-offers-routes and
// coach-product-order-routes already do, so each suite keeps testing its own
// subject rather than re-testing the guard.
jest.mock('@/lib/contact-details-guard', () => ({
  requireContactDetails: jest.fn(async () => null),
}))

const create = jest.fn(async (_params: any) => ({ url: 'https://checkout.stripe.test/session', id: 'cs_ai_1' }))
jest.mock('stripe', () => jest.fn().mockImplementation(() => ({ checkout: { sessions: { create } } })))

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaClient } = require('@prisma/client')
const { POST } = require('@/app/api/stripe/checkout/route')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

function req(body: unknown) {
  return new Request('http://localhost/api/stripe/checkout', {
    method: 'POST',
    body: JSON.stringify(body),
  }) as any
}

async function makeUser() {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`
  return prisma.user.create({
    data: { email: `checkout-${suffix}@test.invalid`, firstName: 'Chk', lastName: 'Out' },
    select: { id: true },
  })
}

beforeAll(async () => {
  process.env.STRIPE_PRICE_STANDER = 'price_stander_test'
  process.env.STRIPE_PRICE_MIRACLE = 'price_miracle_test'
  const rows = await prisma.$queryRawUnsafe('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) throw new Error(`connected to ${rows[0].current_database}`)
})
afterAll(async () => { await prisma.$disconnect() })
beforeEach(() => {
  currentSession = null
  create.mockClear()
})

describe('POST /api/stripe/checkout', () => {
  it('401 when unauthenticated', async () => {
    const res = await POST(req({ tier: 'STANDER' }))
    expect(res.status).toBe(401)
  })

  it('400 for a non-paid tier', async () => {
    const u = await makeUser()
    currentSession = { user: { id: u.id, email: 'u@test.invalid' } }
    const res = await POST(req({ tier: 'FREE' }))
    expect(res.status).toBe(400)
  })

  it('creates a subscription session tagged ai_subscription and returns its url', async () => {
    const u = await makeUser()
    currentSession = { user: { id: u.id, email: 'u@test.invalid' } }
    const res = await POST(req({ tier: 'STANDER' }))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.url).toContain('checkout.stripe.test')
    const arg = create.mock.calls[0][0]
    expect(arg.mode).toBe('subscription')
    expect(arg.line_items[0].price).toBe('price_stander_test')
    expect(arg.metadata).toMatchObject({ type: 'ai_subscription', userId: u.id, tier: 'STANDER' })
    expect(arg.client_reference_id).toBe(u.id)
  })

  it('409 when the user already has a live subscription, and does not call Stripe', async () => {
    const u = await makeUser()
    await prisma.covenantSubscription.create({
      data: { userId: u.id, tier: 'STANDER', status: 'ACTIVE', stripeSubId: 'sub_live' },
    })
    currentSession = { user: { id: u.id, email: 'u@test.invalid' } }
    const res = await POST(req({ tier: 'MIRACLE' }))
    expect(res.status).toBe(409)
    expect(create).not.toHaveBeenCalled()
  })
})
