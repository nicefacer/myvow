/**
 * @jest-environment node
 */

/**
 * Who may list and manage shop products (Slice 23), against a real database
 * through the real routes, session mocked. Pins the multi-tenant rules: only
 * sellers list; non-admin sellers list digital products of their own, pending
 * approval; a seller reaches only their own products (404 otherwise); only
 * MyVow lists physical goods; and the three formerly open endpoints now
 * refuse a signed-out caller. Run `npm run test:db:reset` first.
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

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const listRoute = require('@/app/api/products/route') as typeof import('@/app/api/products/route')
const itemRoute = require('@/app/api/products/[slug]/route') as typeof import('@/app/api/products/[slug]/route')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0

async function makeUser(role: 'MEMBER' | 'COACH' | 'STAFF' | 'VOLUNTEER' | 'ADMIN') {
  n += 1
  return (
    await prisma.user.create({
      data: { email: `shopp-${n}-${run}@example.test`, firstName: 'U', lastName: `N${n}`, role },
      select: { id: true },
    })
  ).id
}
const actAs = (id: string | null) => getServerSession.mockResolvedValue(id ? { user: { id } } : null)
function req(method: string, body?: unknown) {
  return new Request('http://localhost/api/products', {
    method,
    headers: { 'content-type': 'application/json', 'x-forwarded-for': `10.2.${n}.1` },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }) as never
}
const ctx = (slug: string) => ({ params: Promise.resolve({ slug }) }) as never
const listing = (over: Record<string, unknown> = {}) => ({
  name: `Marriage workbook ${run}`,
  description: 'A printable workbook for couples.',
  category: 'Devotionals',
  price: 12,
  ...over,
})
async function create(userId: string, body: Record<string, unknown> = {}) {
  actAs(userId)
  const res = await listRoute.POST(req('POST', listing(body)))
  return { status: res.status, product: ((await res.json()) as { product?: { slug: string; id: string } }).product }
}

beforeAll(async () => {
  const [{ current_database }] = await prisma.$queryRaw<{ current_database: string }[]>`SELECT current_database()`
  if (current_database !== TEST_DB) throw new Error(`Refusing to run against ${current_database}`)
})

afterAll(async () => {
  await prisma.$disconnect()
})

describe('listing a product', () => {
  it('REGRESSION: a signed-out caller can no longer create a product', async () => {
    actAs(null)
    expect((await listRoute.POST(req('POST', listing()))).status).toBe(401)
  })

  it('a member is not a seller', async () => {
    expect((await create(await makeUser('MEMBER'))).status).toBe(403)
  })

  it('coaches, staff and ambassadors list digital products of their own, as drafts', async () => {
    for (const role of ['COACH', 'STAFF', 'VOLUNTEER'] as const) {
      const seller = await makeUser(role)
      const { status, product } = await create(seller)
      expect(status).toBe(201)
      const row = await prisma.product.findUniqueOrThrow({ where: { id: product!.id } })
      // A draft until the file is attached and the seller submits it for review.
      expect(row).toMatchObject({ sellerUserId: seller, isPhysical: false, status: 'DRAFT' })
    }
  })

  it('REGRESSION: a non-admin seller cannot list physical goods, set shipping, or publish', async () => {
    const seller = await makeUser('COACH')
    for (const extra of [{ isPhysical: true }, { shippingCents: 500 }, { status: 'PUBLISHED' }, { sellerUserId: 'someone' }]) {
      const res = await create(seller, extra)
      expect(res.status).toBe(400)
    }
  })

  it('REGRESSION: a digital product cannot be published without its file, even by an admin', async () => {
    const admin = await makeUser('ADMIN')
    expect((await create(admin, { status: 'PUBLISHED' })).status).toBe(409)
    const { product } = await create(admin)
    actAs(admin)
    expect((await itemRoute.PUT(req('PUT', { status: 'PUBLISHED' }), ctx(product!.slug))).status).toBe(409)
  })

  it('an admin lists for MyVow, physical goods and shipping included', async () => {
    const admin = await makeUser('ADMIN')
    const { status, product } = await create(admin, { isPhysical: true, inventory: 10, shippingCents: 700, status: 'PUBLISHED' })
    expect(status).toBe(201)
    const row = await prisma.product.findUniqueOrThrow({ where: { id: product!.id } })
    expect(row).toMatchObject({ sellerUserId: null, isPhysical: true, inventory: 10, shippingCents: 700, status: 'PUBLISHED' })
  })
})

describe('managing a product', () => {
  it('REGRESSION: a signed-out caller can no longer edit or archive any product', async () => {
    const { product } = await create(await makeUser('COACH'))
    actAs(null)
    expect((await itemRoute.PUT(req('PUT', { price: 0.5 }), ctx(product!.slug))).status).toBe(401)
    expect((await itemRoute.DELETE(req('DELETE'), ctx(product!.slug))).status).toBe(401)
  })

  it("REGRESSION: a seller cannot touch another seller's product (404)", async () => {
    const { product } = await create(await makeUser('COACH'))
    actAs(await makeUser('STAFF'))
    expect((await itemRoute.PUT(req('PUT', { price: 1 }), ctx(product!.slug))).status).toBe(404)
    expect((await itemRoute.DELETE(req('DELETE'), ctx(product!.slug))).status).toBe(404)
    const row = await prisma.product.findUniqueOrThrow({ where: { id: product!.id } })
    expect(Number(row.price)).toBe(12)
    expect(row.status).toBe('DRAFT')
  })

  it("a seller's edit to a live listing goes back to review", async () => {
    const seller = await makeUser('COACH')
    const { product } = await create(seller)
    await prisma.product.update({ where: { id: product!.id }, data: { status: 'PUBLISHED' } })
    actAs(seller)
    expect((await itemRoute.PUT(req('PUT', { price: 15 }), ctx(product!.slug))).status).toBe(200)
    const row = await prisma.product.findUniqueOrThrow({ where: { id: product!.id } })
    expect(Number(row.price)).toBe(15)
    expect(row.status).toBe('PENDING_APPROVAL')
  })

  it('archive, never delete', async () => {
    const seller = await makeUser('COACH')
    const { product } = await create(seller)
    actAs(seller)
    expect((await itemRoute.DELETE(req('DELETE'), ctx(product!.slug))).status).toBe(200)
    expect((await prisma.product.findUniqueOrThrow({ where: { id: product!.id } })).status).toBe('ARCHIVED')
  })
})

describe('reading a product', () => {
  it('REGRESSION: an unpublished product is invisible to the public, visible to its seller', async () => {
    const seller = await makeUser('COACH')
    const { product } = await create(seller)
    actAs(null)
    expect((await itemRoute.GET(req('GET'), ctx(product!.slug))).status).toBe(404)
    actAs(seller)
    expect((await itemRoute.GET(req('GET'), ctx(product!.slug))).status).toBe(200)
  })

  it('REGRESSION: a review never returns its author email, and the price shown includes fees', async () => {
    const admin = await makeUser('ADMIN')
    const { product } = await create(admin, { status: 'PUBLISHED', isPhysical: true, inventory: 3 })
    await prisma.review.create({
      data: { productId: product!.id, rating: 5, authorName: 'A', authorEmail: 'secret@example.test', verified: true },
    })
    actAs(null)
    const body = (await (await itemRoute.GET(req('GET'), ctx(product!.slug))).json()) as {
      product: { reviews: Record<string, unknown>[]; basePrice: number; displayPrice: number }
    }
    expect(JSON.stringify(body)).not.toContain('secret@example.test')
    expect(body.product.basePrice).toBe(12)
    expect(body.product.displayPrice).toBeGreaterThan(12)
  })
})
