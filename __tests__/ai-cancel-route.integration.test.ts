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

const cancelSubscriptionAtPeriodEnd = jest.fn(async () => ({ cancelAt: new Date('2026-10-01T00:00:00Z') }))
jest.mock('@/lib/escrow/stripe-gateway', () => ({
  stripeGateway: { cancelSubscriptionAtPeriodEnd },
}))

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaClient } = require('@prisma/client')
const { POST } = require('@/app/api/chatrestore/subscription/cancel/route')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

async function makeUserWithSub(stripeSubId: string | null) {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`
  const u = await prisma.user.create({
    data: { email: `cancel-${suffix}@test.invalid`, firstName: 'C', lastName: 'X' },
    select: { id: true },
  })
  await prisma.covenantSubscription.create({
    data: { userId: u.id, tier: stripeSubId ? 'STANDER' : 'FREE', status: 'ACTIVE', stripeSubId },
  })
  return u.id
}

beforeAll(async () => {
  const rows = await prisma.$queryRawUnsafe('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) throw new Error(`connected to ${rows[0].current_database}`)
})
afterAll(async () => { await prisma.$disconnect() })
beforeEach(() => { currentSession = null; cancelSubscriptionAtPeriodEnd.mockClear() })

describe('POST /api/chatrestore/subscription/cancel', () => {
  it('401 when unauthenticated', async () => {
    const res = await POST()
    expect(res.status).toBe(401)
  })

  it('400 when the user has no stripe subscription', async () => {
    const userId = await makeUserWithSub(null)
    currentSession = { user: { id: userId } }
    const res = await POST()
    expect(res.status).toBe(400)
    expect(cancelSubscriptionAtPeriodEnd).not.toHaveBeenCalled()
  })

  it('cancels at period end and returns the date', async () => {
    const userId = await makeUserWithSub('sub_cancel_1')
    currentSession = { user: { id: userId } }
    const res = await POST()
    expect(res.status).toBe(200)
    expect(cancelSubscriptionAtPeriodEnd).toHaveBeenCalledWith('sub_cancel_1')
  })
})
