/**
 * @jest-environment node
 */

/**
 * POST /api/admin/shop-fee (Slice 23, Model A) against a real database:
 * admin-only; a change retires the current version and inserts a new one;
 * percentage OR flat; two simultaneous changes leave one live fee; and the
 * checkout reads the new fee at once. The fee is global, so the table is
 * restored afterwards. Run `npm run test:db:reset` first.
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
const route = require('@/app/api/admin/shop-fee/route') as typeof import('@/app/api/admin/shop-fee/route')
const { activeShopFee } = require('@/lib/shop/orders') as typeof import('@/lib/shop/orders')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0
let before: { id: string; retiredAt: Date | null }[] = []

async function makeUser(role: 'ADMIN' | 'STAFF' | 'MEMBER') {
  n += 1
  return (
    await prisma.user.create({
      data: { email: `sfee-${n}-${run}@example.test`, firstName: 'U', lastName: `N${n}`, role },
      select: { id: true },
    })
  ).id
}
const post = (body: unknown) =>
  new Request('http://localhost/api/admin/shop-fee', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
const actAs = (id: string) => getServerSession.mockResolvedValue({ user: { id } })
const live = () => prisma.shopFeeSetting.findMany({ where: { retiredAt: null } })

beforeAll(async () => {
  const [{ current_database }] = await prisma.$queryRaw<{ current_database: string }[]>`SELECT current_database()`
  if (current_database !== TEST_DB) throw new Error(`Refusing to run against ${current_database}`)
  before = await prisma.shopFeeSetting.findMany({ select: { id: true, retiredAt: true } })
})

afterAll(async () => {
  await prisma.shopFeeSetting.deleteMany({ where: { id: { notIn: before.map((b) => b.id) } } })
  for (const row of before) await prisma.shopFeeSetting.update({ where: { id: row.id }, data: { retiredAt: row.retiredAt } })
  await prisma.$disconnect()
})

it('REGRESSION: only an admin may set the shop fee', async () => {
  const count = await prisma.shopFeeSetting.count()
  for (const role of ['STAFF', 'MEMBER'] as const) {
    actAs(await makeUser(role))
    expect((await route.POST(post({ kind: 'PERCENT', amount: 500 }))).status).toBe(403)
  }
  expect(await prisma.shopFeeSetting.count()).toBe(count)
})

it('versions the fee, percentage or flat, and the checkout reads the new one', async () => {
  const admin = await makeUser('ADMIN')
  actAs(admin)
  expect((await route.POST(post({ kind: 'PERCENT', amount: 800, note: `test ${run}` }))).status).toBe(201)
  expect(await activeShopFee()).toEqual({ kind: 'PERCENT', amount: 800 })
  const first = (await live())[0]
  expect((await route.POST(post({ kind: 'FLAT', amount: 150 }))).status).toBe(201)
  expect(await activeShopFee()).toEqual({ kind: 'FLAT', amount: 150 })
  const old = await prisma.shopFeeSetting.findUniqueOrThrow({ where: { id: first.id } })
  expect(old).toMatchObject({ kind: 'PERCENT', amount: 800 })
  expect(old.retiredAt).not.toBeNull()
})

it('REGRESSION: two simultaneous changes leave exactly one live fee', async () => {
  actAs(await makeUser('ADMIN'))
  const results = await Promise.all([route.POST(post({ kind: 'FLAT', amount: 100 })), route.POST(post({ kind: 'FLAT', amount: 200 }))])
  expect(results.map((r) => r.status)).toEqual([201, 201])
  expect(await live()).toHaveLength(1)
})

it('refuses a fee above the caps', async () => {
  actAs(await makeUser('ADMIN'))
  expect((await route.POST(post({ kind: 'PERCENT', amount: 5001 }))).status).toBe(400)
  expect((await route.POST(post({ kind: 'FLAT', amount: 10_001 }))).status).toBe(400)
  expect((await route.POST(post({ kind: 'BOGUS', amount: 1 }))).status).toBe(400)
})
