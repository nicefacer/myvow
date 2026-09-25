/**
 * @jest-environment node
 */
export {} // force module scope, matching the other *.integration.test.ts files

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

const create = jest.fn(async (_params: any) => ({ id: 'cs_gift_1', url: 'https://checkout.stripe.test/gift' }))
jest.mock('stripe', () => jest.fn().mockImplementation(() => ({ checkout: { sessions: { create } } })))

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaClient } = require('@prisma/client')
const { POST: checkout } = require('@/app/api/checkout/route')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

function req(body: unknown) {
  return new Request('http://localhost/api/checkout', { method: 'POST', body: JSON.stringify(body) }) as any
}

async function makeUser() {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`
  return prisma.user.create({
    data: { email: `gift-${suffix}@test.invalid`, firstName: 'Gift', lastName: 'Test' },
    select: { id: true, email: true },
  })
}

async function makeProduct() {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`
  return prisma.product.create({
    data: {
      name: 'Gift Item', slug: `gift-item-${suffix}`, description: 'x', category: 'Books',
      tags: '', price: 20, images: '[]', status: 'PUBLISHED',
    },
  })
}

beforeAll(async () => {
  const rows = await prisma.$queryRawUnsafe('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) throw new Error(`connected to ${rows[0].current_database}`)
})
afterAll(async () => { await prisma.$disconnect() })
beforeEach(() => { currentSession = null; create.mockClear() })

describe('Pay-for-a-friend checkout', () => {
  it('creates an Order attributed to the friend, paid by the caller', async () => {
    const payer = await makeUser()
    const friend = await makeUser()
    const product = await makeProduct()
    currentSession = { user: { id: payer.id, email: payer.email } }

    const res = await checkout(req({
      type: 'shop',
      items: [{ productId: product.id, name: product.name, price: 20, quantity: 2 }],
      beneficiaryEmail: friend.email,
    }))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.url).toBe('https://checkout.stripe.test/gift')

    const order = await prisma.order.findFirst({ where: { paidByUserId: payer.id } })
    expect(order?.userId).toBe(friend.id)
    expect(Number(order?.total)).toBe(40)

    const metadataArg = create.mock.calls[0][0]
    expect(metadataArg.metadata.orderId).toBe(order!.id)
  })

  it('404s when the friend email has no MyVow account', async () => {
    const payer = await makeUser()
    const product = await makeProduct()
    currentSession = { user: { id: payer.id, email: payer.email } }

    const res = await checkout(req({
      type: 'shop',
      items: [{ productId: product.id, name: product.name, price: 20, quantity: 1 }],
      beneficiaryEmail: 'nobody-here@test.invalid',
    }))
    expect(res.status).toBe(404)
  })

  it('401s an unauthenticated gift checkout', async () => {
    const product = await makeProduct()
    currentSession = null
    const res = await checkout(req({
      type: 'shop',
      items: [{ productId: product.id, name: product.name, price: 20, quantity: 1 }],
      beneficiaryEmail: 'someone@test.invalid',
    }))
    expect(res.status).toBe(401)
  })

  it('an ordinary self-checkout (no beneficiaryEmail) is unaffected', async () => {
    const payer = await makeUser()
    const product = await makeProduct()
    currentSession = { user: { id: payer.id, email: payer.email } }
    const res = await checkout(req({
      type: 'shop',
      items: [{ productId: product.id, name: product.name, price: 20, quantity: 1 }],
    }))
    expect(res.status).toBe(200)
    const metadataArg = create.mock.calls[0][0]
    expect(metadataArg.metadata.orderId).toBeUndefined()
  })
})
