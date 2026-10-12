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
// The moderation agent degrades to { flagged: false } without a key -- keep
// this suite network-free and deterministic.
delete process.env.TOGETHER_API_KEY

let currentSession: any = null
jest.mock('next-auth', () => ({ getServerSession: jest.fn(async () => currentSession) }))

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaClient } = require('@prisma/client')
const { POST: createPromotion } = require('@/app/api/promotions/route')
const { POST: decidePromotion } = require('@/app/api/admin/promotions/[id]/route')
const { handleCheckoutCompleted } = require('@/lib/stripe-checkout')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

function req(body: unknown) {
  return new Request('http://localhost/api/promotions', { method: 'POST', body: JSON.stringify(body) }) as any
}

async function makeUser(role = 'MEMBER') {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`
  return prisma.user.create({
    data: { email: `promo-${suffix}@test.invalid`, firstName: 'Promo', lastName: 'Test', role },
    select: { id: true, email: true },
  })
}

beforeAll(async () => {
  const rows = await prisma.$queryRawUnsafe('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) throw new Error(`connected to ${rows[0].current_database}`)
})
afterAll(async () => { await prisma.$disconnect() })
beforeEach(() => { currentSession = null })

describe('PromotionRequest state machine (promote an event end to end)', () => {
  // Slice 25c: only a PAID listing waits for a fee after approval; this case is
  // a paid event, still settled through the legacy tier rail.
  it('paid event: inquiry -> DRAFT event, admin approve -> APPROVED, pay -> LIVE + PUBLISHED + boosted', async () => {
    const member = await makeUser()
    const admin = await makeUser('ADMIN')

    currentSession = { user: { id: member.id, email: member.email, role: 'MEMBER' } }
    const startDate = new Date(Date.now() + 7 * 86400_000).toISOString()
    const endDate = new Date(Date.now() + 7 * 86400_000 + 3600_000).toISOString()
    const createRes = await createPromotion(req({
      entityType: 'EVENT',
      title: `Marriage retreat ${Date.now()}`,
      description: 'A weekend retreat for couples.',
      startDate, endDate,
      location: 'Online',
      isFree: false,
      price: '120.00',
    }))
    expect(createRes.status).toBe(201)
    const { promotion } = await createRes.json()
    expect(promotion.status).toBe('PENDING')

    const event = await prisma.event.findUnique({ where: { id: promotion.entityId } })
    expect(event?.status).toBe('DRAFT')
    expect(event?.submittedByUserId).toBe(member.id)

    // Admin approves -- entity is still not published.
    currentSession = { user: { id: admin.id, email: admin.email, role: 'ADMIN' } }
    const approveRes = await decidePromotion(
      new Request('http://localhost/api/admin/promotions/x', {
        method: 'POST', body: JSON.stringify({ decision: 'APPROVE' }),
      }) as any,
      { params: Promise.resolve({ id: promotion.id }) }
    )
    expect(approveRes.status).toBe(200)
    const approved = (await approveRes.json()).promotion
    expect(approved.status).toBe('APPROVED')

    const stillDraft = await prisma.event.findUnique({ where: { id: promotion.entityId } })
    expect(stillDraft?.status).toBe('DRAFT')

    // Simulate the Stripe webhook for the promotion fee.
    await handleCheckoutCompleted('promotion_fee', {
      metadata: { type: 'promotion_fee', promotionRequestId: promotion.id, feeTier: 'STANDARD' },
    } as any)

    const finalPromotion = await prisma.promotionRequest.findUnique({ where: { id: promotion.id } })
    expect(finalPromotion?.status).toBe('LIVE')
    expect(finalPromotion?.feeTier).toBe('STANDARD')

    const publishedEvent = await prisma.event.findUnique({ where: { id: promotion.entityId } })
    expect(publishedEvent?.status).toBe('PUBLISHED')
    expect(publishedEvent?.boostedUntil).not.toBeNull()

    // Idempotent: a redelivered webhook does not re-run the publish/boost.
    const boostedUntilFirst = publishedEvent!.boostedUntil!.getTime()
    await handleCheckoutCompleted('promotion_fee', {
      metadata: { type: 'promotion_fee', promotionRequestId: promotion.id, feeTier: 'STANDARD' },
    } as any)
    const afterRedelivery = await prisma.event.findUnique({ where: { id: promotion.entityId } })
    expect(afterRedelivery?.boostedUntil?.getTime()).toBe(boostedUntilFirst)
  })

  it('admin reject cancels the underlying DRAFT event', async () => {
    const member = await makeUser()
    const admin = await makeUser('ADMIN')

    currentSession = { user: { id: member.id, email: member.email, role: 'MEMBER' } }
    const startDate = new Date(Date.now() + 7 * 86400_000).toISOString()
    const endDate = new Date(Date.now() + 7 * 86400_000 + 3600_000).toISOString()
    const createRes = await createPromotion(req({
      entityType: 'EVENT',
      title: `Rejected event ${Date.now()}`,
      description: 'Should get rejected.',
      startDate, endDate,
    }))
    const { promotion } = await createRes.json()

    currentSession = { user: { id: admin.id, email: admin.email, role: 'ADMIN' } }
    const rejectRes = await decidePromotion(
      new Request('http://localhost/api/admin/promotions/x', {
        method: 'POST', body: JSON.stringify({ decision: 'REJECT', note: 'Not a fit for our directory.' }),
      }) as any,
      { params: Promise.resolve({ id: promotion.id }) }
    )
    expect(rejectRes.status).toBe(200)

    const event = await prisma.event.findUnique({ where: { id: promotion.entityId } })
    expect(event?.status).toBe('CANCELLED')
  })

  it('a non-staff caller cannot decide a promotion request', async () => {
    const member = await makeUser()
    currentSession = { user: { id: member.id, email: member.email, role: 'MEMBER' } }
    const res = await decidePromotion(
      new Request('http://localhost/api/admin/promotions/x', {
        method: 'POST', body: JSON.stringify({ decision: 'APPROVE' }),
      }) as any,
      { params: Promise.resolve({ id: 'nonexistent' }) }
    )
    expect(res.status).toBe(403)
  })
})
