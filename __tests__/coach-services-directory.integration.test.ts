/**
 * @jest-environment node
 */

/**
 * The services view of /meet-your-coach (spec 5.4): every published product
 * from every published storefront, and nothing else -- not a draft or private
 * product, not a product on an unpublished storefront -- with only card fields.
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

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const { listPublishedProducts } = require('@/lib/coach-products/public') as typeof import('@/lib/coach-products/public')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0

async function storefront(isPublished: boolean) {
  n += 1
  const user = await prisma.user.create({
    data: { email: `csvc-${n}-${run}@example.test`, firstName: 'U', lastName: `N${n}`, role: 'COACH' },
    select: { id: true },
  })
  return prisma.coachProfile.create({
    data: { userId: user.id, handle: `csvc-${n}-${run}`, displayName: `Coach ${n}`, title: 'T', about: 'a', isPublished },
    select: { id: true, handle: true },
  })
}
async function product(profileId: string, visibility: 'PUBLISHED' | 'DRAFT' | 'PRIVATE', title: string) {
  n += 1
  return prisma.coachProduct.create({
    data: {
      profileId,
      slug: `p-${n}-${run}`,
      productType: 'ONE_ON_ONE',
      title,
      description: 'd',
      visibility,
      packages: { create: [{ tier: 'BASIC', name: 'Basic', priceCents: 12_000 }] },
    },
    select: { id: true },
  })
}

beforeAll(async () => {
  const [{ current_database }] = await prisma.$queryRaw<{ current_database: string }[]>`SELECT current_database()`
  if (current_database !== TEST_DB) throw new Error(`Refusing to run against ${current_database}`)
})

afterAll(async () => {
  await prisma.$disconnect()
})

it('lists published products across coaches and nothing unpublished', async () => {
  const live = await storefront(true)
  const other = await storefront(true)
  const hidden = await storefront(false)
  const a = await product(live.id, 'PUBLISHED', `A ${run}`)
  const b = await product(other.id, 'PUBLISHED', `B ${run}`)
  const draft = await product(live.id, 'DRAFT', `Draft ${run}`)
  const priv = await product(live.id, 'PRIVATE', `Private ${run}`)
  const onHidden = await product(hidden.id, 'PUBLISHED', `Hidden ${run}`)

  const ids = (await listPublishedProducts(1000)).map((p) => p.id)
  expect(ids).toEqual(expect.arrayContaining([a.id, b.id]))
  for (const excluded of [draft.id, priv.id, onHidden.id]) expect(ids).not.toContain(excluded)
})

it('returns only what a card shows, with the coach handle to link to', async () => {
  const live = await storefront(true)
  const p = await product(live.id, 'PUBLISHED', `Card ${run}`)
  const row = (await listPublishedProducts(1000)).find((r) => r.id === p.id)!
  expect(row.profile).toEqual({ handle: live.handle, displayName: expect.any(String), avatar: null })
  expect(row.packages[0].priceCents).toBe(12_000)
  expect(row).not.toHaveProperty('reviews')
  expect(row).not.toHaveProperty('description')
})
