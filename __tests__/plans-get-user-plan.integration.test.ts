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

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaClient } = require('@prisma/client')
const { getUserPlan } = require('@/lib/plans')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

async function makeUser(role?: string) {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`
  return prisma.user.create({
    data: {
      email: `plan-${suffix}@test.invalid`,
      firstName: 'Plan',
      lastName: 'Test',
      ...(role ? { role } : {}),
    },
    select: { id: true },
  })
}

beforeAll(async () => {
  const rows = await prisma.$queryRawUnsafe('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) throw new Error(`connected to ${rows[0].current_database}`)
})
afterAll(async () => {
  await prisma.$disconnect()
})

describe('getUserPlan', () => {
  it('a user with no subscription row is FREE', async () => {
    const u = await makeUser()
    expect(await getUserPlan(u.id)).toBe('FREE')
  })

  it('an unauthenticated/null userId is FREE', async () => {
    expect(await getUserPlan(null)).toBe('FREE')
    expect(await getUserPlan(undefined)).toBe('FREE')
  })

  it('reads an ACTIVE paid subscription', async () => {
    const u = await makeUser()
    await prisma.covenantSubscription.create({
      data: { userId: u.id, tier: 'MIRACLE', status: 'ACTIVE' },
    })
    expect(await getUserPlan(u.id)).toBe('MIRACLE')
  })

  it('keeps the tier during a PAST_DUE grace period', async () => {
    const u = await makeUser()
    await prisma.covenantSubscription.create({
      data: { userId: u.id, tier: 'STANDER', status: 'PAST_DUE' },
    })
    expect(await getUserPlan(u.id)).toBe('STANDER')
  })

  it('drops to FREE once CANCELED', async () => {
    const u = await makeUser()
    await prisma.covenantSubscription.create({
      data: { userId: u.id, tier: 'MIRACLE', status: 'CANCELED' },
    })
    expect(await getUserPlan(u.id)).toBe('FREE')
  })

  // ChatRestore is included in the coach membership (owner-confirmed
  // 2026-10-10). These read role off a real User row, which is the part
  // resolvePlan's unit tests cannot cover.
  it('floors an approved coach at MIRACLE with no subscription row', async () => {
    const u = await makeUser('COACH')
    expect(await getUserPlan(u.id)).toBe('MIRACLE')
  })

  it('keeps a coach at MIRACLE after the Stripe downgrade path writes FREE/CANCELED', async () => {
    const u = await makeUser('COACH')
    await prisma.covenantSubscription.create({
      data: { userId: u.id, tier: 'FREE', status: 'CANCELED' },
    })
    expect(await getUserPlan(u.id)).toBe('MIRACLE')
  })

  it('gives a pending applicant (still MEMBER) nothing', async () => {
    const u = await makeUser('MEMBER')
    expect(await getUserPlan(u.id)).toBe('FREE')
  })
})
