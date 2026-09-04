/**
 * @jest-environment node
 */
export {} // force module scope: this script-style test file otherwise collides
// at the `tsc --noEmit` global scope with __tests__/connect-sync.integration.test.ts,
// which declares the same top-level TEST_DB/PrismaClient/prisma names.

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
const {
  activateAiSubscription,
  markAiSubscriptionPastDue,
  downgradeAiSubscriptionToFree,
} = require('@/lib/ai-subscription')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

async function makeUser() {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`
  return prisma.user.create({
    data: { email: `ai-${suffix}@test.invalid`, firstName: 'Ai', lastName: 'Sub' },
    select: { id: true },
  })
}

beforeAll(async () => {
  const rows = await prisma.$queryRawUnsafe('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) throw new Error(`connected to ${rows[0].current_database}`)
})
afterAll(async () => { await prisma.$disconnect() })

describe('AI subscription appliers', () => {
  it('activate upserts tier + ACTIVE and stores the Stripe ids, idempotently', async () => {
    const u = await makeUser()
    for (let i = 0; i < 2; i++) {
      await activateAiSubscription({
        userId: u.id, tier: 'STANDER', stripeCustomerId: 'cus_1', stripeSubscriptionId: 'sub_1',
      })
    }
    const rows = await prisma.covenantSubscription.findMany({ where: { userId: u.id } })
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ tier: 'STANDER', status: 'ACTIVE', stripeSubId: 'sub_1', stripeId: 'cus_1', messageCount: 0 })
  })

  it('past-due flags status without dropping the tier', async () => {
    const u = await makeUser()
    await activateAiSubscription({ userId: u.id, tier: 'MIRACLE', stripeCustomerId: 'cus_2', stripeSubscriptionId: 'sub_2' })
    await markAiSubscriptionPastDue('sub_2')
    const row = await prisma.covenantSubscription.findUnique({ where: { userId: u.id } })
    expect(row.status).toBe('PAST_DUE')
    expect(row.tier).toBe('MIRACLE')
  })

  it('downgrade drops the tier to FREE and CANCELED', async () => {
    const u = await makeUser()
    await activateAiSubscription({ userId: u.id, tier: 'STANDER', stripeCustomerId: 'cus_3', stripeSubscriptionId: 'sub_3' })
    await downgradeAiSubscriptionToFree('sub_3')
    const row = await prisma.covenantSubscription.findUnique({ where: { userId: u.id } })
    expect(row.tier).toBe('FREE')
    expect(row.status).toBe('CANCELED')
    expect(row.stripeSubId).toBeNull()
  })

  it('an event for an unknown subscription changes nothing', async () => {
    await expect(downgradeAiSubscriptionToFree('sub_does_not_exist')).resolves.toBeUndefined()
  })
})
