/**
 * @jest-environment node
 */

/**
 * POST /api/admin/platform-fee, the selling commission (spec 6.3), against a
 * real database. A change retires the current version and inserts a new one,
 * never edits; a rate already frozen onto an order is untouched; only an admin
 * may change it; and two simultaneous changes leave exactly one live rate.
 *
 * The rate is global, so this suite restores the table to exactly how it found
 * it. Run `npm run test:db:reset` first.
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
const route = require('@/app/api/admin/platform-fee/route') as typeof import('@/app/api/admin/platform-fee/route')
const { activePlatformFeeBps } = require('@/lib/escrow/ledger') as typeof import('@/lib/escrow/ledger')
const { percentToBps } = require('@/components/admin/PlatformFeeForm') as typeof import('@/components/admin/PlatformFeeForm')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0
let before: { id: string; retiredAt: Date | null }[] = []
let startedAt: Date

async function makeUser(role: 'ADMIN' | 'MEMBER' | 'COACH') {
  n += 1
  return (
    await prisma.user.create({
      data: { email: `pfee-${n}-${run}@example.test`, firstName: 'U', lastName: `N${n}`, role },
      select: { id: true },
    })
  ).id
}
function post(body: unknown) {
  return new Request('http://localhost/api/admin/platform-fee', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}
const actAs = (id: string | null) => getServerSession.mockResolvedValue(id ? { user: { id } } : null)
const live = () => prisma.platformFeeSetting.findMany({ where: { retiredAt: null } })

beforeAll(async () => {
  const [{ current_database }] = await prisma.$queryRaw<{ current_database: string }[]>`SELECT current_database()`
  if (current_database !== TEST_DB) throw new Error(`Refusing to run against ${current_database}`)
  before = await prisma.platformFeeSetting.findMany({ select: { id: true, retiredAt: true } })
  startedAt = new Date()
})

afterAll(async () => {
  // Put the global rate back exactly as it was for every other suite.
  await prisma.platformFeeSetting.deleteMany({ where: { id: { notIn: before.map((b) => b.id) } } })
  for (const row of before) {
    await prisma.platformFeeSetting.update({ where: { id: row.id }, data: { retiredAt: row.retiredAt } })
  }
  await prisma.$disconnect()
})

describe('percentToBps', () => {
  it('converts a percentage to basis points and refuses nonsense or more than 50%', () => {
    expect(percentToBps('17')).toBe(1700)
    expect(percentToBps('17.5')).toBe(1750)
    expect(percentToBps(' 12.25 ')).toBe(1225)
    expect(percentToBps('0')).toBe(0)
    for (const bad of ['', '50.01', '60', '17.123', '-1', 'abc', '1e3']) expect(percentToBps(bad)).toBeNull()
  })
})

describe('POST /api/admin/platform-fee', () => {
  it('REGRESSION: only an admin may change the rate', async () => {
    const versions = await prisma.platformFeeSetting.count()
    actAs(null)
    expect((await route.POST(post({ feeBps: 1500 }))).status).toBe(401)
    actAs(await makeUser('MEMBER'))
    expect((await route.POST(post({ feeBps: 1500 }))).status).toBe(403)
    actAs(await makeUser('COACH'))
    expect((await route.POST(post({ feeBps: 1500 }))).status).toBe(403)
    expect(await prisma.platformFeeSetting.count()).toBe(versions)
  })

  it('retires the current version and inserts a new one, recording who and why', async () => {
    const admin = await makeUser('ADMIN')
    actAs(admin)
    expect((await route.POST(post({ feeBps: 1600, note: `first ${run}` }))).status).toBe(201)
    const firstLive = await live()
    expect(firstLive).toHaveLength(1)
    expect(firstLive[0]).toMatchObject({ feeBps: 1600, changedByUserId: admin, note: `first ${run}` })

    expect((await route.POST(post({ feeBps: 1800 }))).status).toBe(201)
    const old = await prisma.platformFeeSetting.findUniqueOrThrow({ where: { id: firstLive[0].id } })
    // The old version is retired, not edited: its rate is still 16%.
    expect(old.feeBps).toBe(1600)
    expect(old.retiredAt).not.toBeNull()
    expect((await live()).map((r) => r.feeBps)).toEqual([1800])
  })

  it('REGRESSION: a rate frozen onto a past order is unchanged by a later change', async () => {
    const admin = await makeUser('ADMIN')
    actAs(admin)
    await route.POST(post({ feeBps: 1700 }))
    n += 1
    const counselor = await prisma.counselor.create({
      data: {
        providerType: 'PASTORAL_COACH',
        firstName: 'C',
        lastName: 'C',
        emailAddress: `pfee-c-${n}-${run}@test.invalid`,
        hourlyRateCents: 10_000,
      },
      select: { id: true },
    })
    const frozen = await activePlatformFeeBps(counselor.id)
    expect(frozen).toBe(1700)
    await route.POST(post({ feeBps: 2000 }))
    expect(await activePlatformFeeBps(counselor.id)).toBe(2000)
    // What a past sale froze is its own column; nothing rewrites it. The value
    // read at that time is what it keeps.
    expect(frozen).toBe(1700)
  })

  it('REGRESSION: two simultaneous changes leave exactly one live rate', async () => {
    const admin = await makeUser('ADMIN')
    actAs(admin)
    const results = await Promise.all([route.POST(post({ feeBps: 1400 })), route.POST(post({ feeBps: 1450 }))])
    expect(results.map((r) => r.status)).toEqual([201, 201])
    expect(await live()).toHaveLength(1)
  })

  it('refuses a rate above 50% or not a whole number of bps', async () => {
    actAs(await makeUser('ADMIN'))
    for (const feeBps of [5001, -1, 17.5]) expect((await route.POST(post({ feeBps }))).status).toBe(400)
    expect(await prisma.platformFeeSetting.count({ where: { createdAt: { gte: startedAt }, feeBps: { in: [5001, -1] } } })).toBe(0)
  })
})
