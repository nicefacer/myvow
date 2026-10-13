/**
 * @jest-environment node
 */

/**
 * The in-chat offer repository against a real database. Proves the lazy
 * expiry, the hashed scope, and that every status change is scoped by owner
 * AND legal source status, so a not-owned id is the same answer as an illegal
 * transition. Run `npm run test:db:reset` first.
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
const offers = require('@/lib/coach-offers/offers') as typeof import('@/lib/coach-offers/offers')
/* eslint-enable @typescript-eslint/no-require-imports */
const { effectiveStatus, createOffer, listThreadOffers, offerForBuyer, declineOffer, withdrawOffer, claimOffer, releaseClaim } =
  offers

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0

async function makeUser() {
  n += 1
  return prisma.user.create({
    data: { email: `coffer-${n}-${run}@example.test`, firstName: 'U', lastName: `N${n}`, role: 'MEMBER' },
    select: { id: true, subjectId: true },
  })
}
async function makeCounselor() {
  n += 1
  const c = await prisma.counselor.create({
    data: {
      providerType: 'PASTORAL_COACH',
      firstName: 'Offer',
      lastName: 'Fixture',
      emailAddress: `coffer-c-${n}-${run}@test.invalid`,
      hourlyRateCents: 10_000,
      isApproved: true,
      approvedAt: new Date(),
      payoutsEnabled: true,
    },
    select: { id: true },
  })
  return c.id
}
async function makeThread(a: string, b: string) {
  const convo = await prisma.conversation.create({
    data: { participants: { create: [{ userId: a }, { userId: b }] } },
    select: { id: true },
  })
  return convo.id
}

const INCLUDED = 'Three ninety-minute sessions and a written plan.'
const EXCLUDED = 'No crisis support.'

let coachUserId: string
let counselorId: string
let otherCounselorId: string
let buyer: { id: string; subjectId: string }
let other: { id: string; subjectId: string }
let conversationId: string

function input(overrides: Partial<Parameters<typeof createOffer>[0]> = {}) {
  return {
    counselorId,
    subjectId: buyer.subjectId,
    conversationId,
    senderUserId: coachUserId,
    kind: 'CUSTOM_SESSION' as const,
    title: 'Couples intensive',
    description: null,
    amountCents: 30_000,
    currency: 'USD',
    includedDeliverables: INCLUDED,
    exclusions: EXCLUDED,
    durationLabel: '3 hours',
    deliveryDays: 14,
    expiresInDays: 14,
    moderationFlag: null,
    ...overrides,
  }
}

beforeAll(async () => {
  const [{ current_database }] = await prisma.$queryRaw<{ current_database: string }[]>`SELECT current_database()`
  if (current_database !== TEST_DB) throw new Error(`Refusing to run against ${current_database}`)
})

beforeEach(async () => {
  coachUserId = (await makeUser()).id
  counselorId = await makeCounselor()
  otherCounselorId = await makeCounselor()
  buyer = await makeUser()
  other = await makeUser()
  conversationId = await makeThread(coachUserId, buyer.id)
})

afterAll(async () => {
  await prisma.$disconnect()
})

describe('effectiveStatus (pure)', () => {
  it('REGRESSION: a SENT quote past its expiry reads EXPIRED without a job having run', () => {
    // Expiry is lazy here, as it is for boostedUntil and UserPresence.
    const past = new Date(Date.now() - 1000)
    expect(effectiveStatus({ status: 'SENT', expiresAt: past })).toBe('EXPIRED')
  })
  it('leaves a terminal status alone even if the expiry has passed', () => {
    const past = new Date(Date.now() - 1000)
    for (const status of ['ACCEPTED', 'DECLINED', 'WITHDRAWN']) {
      expect(effectiveStatus({ status, expiresAt: past })).toBe(status)
    }
  })
  it('a SENT quote inside its window is still SENT', () => {
    expect(effectiveStatus({ status: 'SENT', expiresAt: new Date(Date.now() + 60_000) })).toBe('SENT')
  })
})

describe('createOffer', () => {
  it('stores the offer against the thread with a hashed scope, and an OFFER message carries it', async () => {
    const created = await createOffer(input())
    expect(created).not.toBeNull()
    const row = await prisma.serviceQuote.findUniqueOrThrow({ where: { id: created!.id } })
    expect(row.conversationId).toBe(conversationId)
    expect(row.status).toBe('SENT')
    expect(row.contentHash).toMatch(/^[0-9a-f]{64}$/)
    expect(row.durationLabel).toBe('3 hours')
    const message = await prisma.message.findUniqueOrThrow({ where: { id: created!.messageId } })
    expect(message.kind).toBe('OFFER')
    expect(message.offerId).toBe(created!.id)
    expect(message.senderId).toBe(coachUserId)
  })

  it('REGRESSION: a scope hash is stable for the same text and differs for different text', async () => {
    const a = await createOffer(input())
    const b = await createOffer(input())
    const c = await createOffer(input({ exclusions: 'No crisis support. No weekends.' }))
    const [ra, rb, rc] = await Promise.all(
      [a!, b!, c!].map((o) => prisma.serviceQuote.findUniqueOrThrow({ where: { id: o.id } }))
    )
    expect(ra.contentHash).toBe(rb.contentHash)
    expect(rc.contentHash).not.toBe(ra.contentHash)
  })

  it('REGRESSION: a sender who is not in the thread writes nothing', async () => {
    const before = await prisma.serviceQuote.count({ where: { conversationId } })
    expect(await createOffer(input({ senderUserId: other.id }))).toBeNull()
    expect(await prisma.serviceQuote.count({ where: { conversationId } })).toBe(before)
  })
})

describe('offerForBuyer / declineOffer / withdrawOffer', () => {
  it('REGRESSION: another buyer cannot read or decline an offer', async () => {
    // Fail-closed: not theirs is null / false, never a 403.
    const { id } = (await createOffer(input()))!
    expect(await offerForBuyer(id, other.subjectId)).toBeNull()
    expect(await declineOffer(id, other.subjectId)).toBe(false)
    expect((await prisma.serviceQuote.findUniqueOrThrow({ where: { id } })).status).toBe('SENT')
  })

  it('a malformed id is no offer, not a driver error', async () => {
    expect(await offerForBuyer('not-a-uuid', buyer.subjectId)).toBeNull()
    expect(await declineOffer('not-a-uuid', buyer.subjectId)).toBe(false)
  })

  it('REGRESSION: another coach cannot withdraw an offer', async () => {
    const { id } = (await createOffer(input()))!
    expect(await withdrawOffer(id, otherCounselorId)).toBe(false)
    expect((await prisma.serviceQuote.findUniqueOrThrow({ where: { id } })).status).toBe('SENT')
    expect(await withdrawOffer(id, counselorId)).toBe(true)
    expect((await prisma.serviceQuote.findUniqueOrThrow({ where: { id } })).status).toBe('WITHDRAWN')
  })

  it('declining moves SENT to DECLINED, and a second decline is a no-op', async () => {
    const { id } = (await createOffer(input()))!
    expect(await declineOffer(id, buyer.subjectId)).toBe(true)
    const first = await prisma.serviceQuote.findUniqueOrThrow({ where: { id } })
    expect(first.status).toBe('DECLINED')
    expect(await declineOffer(id, buyer.subjectId)).toBe(false)
    const second = await prisma.serviceQuote.findUniqueOrThrow({ where: { id } })
    expect(second.updatedAt.getTime()).toBe(first.updatedAt.getTime())
  })

  it('REGRESSION: an ACCEPTED offer cannot be declined or withdrawn', async () => {
    const { id } = (await createOffer(input()))!
    expect(await claimOffer(id, buyer.subjectId)).toBe(true)
    expect(await declineOffer(id, buyer.subjectId)).toBe(false)
    expect(await withdrawOffer(id, counselorId)).toBe(false)
    expect((await prisma.serviceQuote.findUniqueOrThrow({ where: { id } })).status).toBe('ACCEPTED')
  })

  it('REGRESSION: an expired offer cannot be declined or claimed', async () => {
    const { id } = (await createOffer(input()))!
    await prisma.serviceQuote.update({ where: { id }, data: { expiresAt: new Date(Date.now() - 1000) } })
    expect(await declineOffer(id, buyer.subjectId)).toBe(false)
    expect(await claimOffer(id, buyer.subjectId)).toBe(false)
  })
})

describe('claimOffer / releaseClaim', () => {
  it('REGRESSION: only one of two simultaneous claims wins', async () => {
    const { id } = (await createOffer(input()))!
    const results = await Promise.all([claimOffer(id, buyer.subjectId), claimOffer(id, buyer.subjectId)])
    expect(results.filter(Boolean)).toHaveLength(1)
  })

  it('releasing a claim with no escrow reopens the offer; one with an escrow stays accepted', async () => {
    const { id } = (await createOffer(input()))!
    await claimOffer(id, buyer.subjectId)
    await releaseClaim(id)
    expect((await prisma.serviceQuote.findUniqueOrThrow({ where: { id } })).status).toBe('SENT')

    await claimOffer(id, buyer.subjectId)
    await prisma.serviceQuote.update({ where: { id }, data: { acceptedEscrowId: '00000000-0000-4000-8000-000000000000' } })
    await releaseClaim(id)
    expect((await prisma.serviceQuote.findUniqueOrThrow({ where: { id } })).status).toBe('ACCEPTED')
  })
})

describe('listThreadOffers', () => {
  it('returns the thread offers for a participant, newest last, with expiry resolved', async () => {
    const first = (await createOffer(input({ title: 'First' })))!
    const second = (await createOffer(input({ title: 'Second' })))!
    await prisma.serviceQuote.update({ where: { id: first.id }, data: { expiresAt: new Date(Date.now() - 1000) } })
    const list = await listThreadOffers(conversationId, buyer.id)
    expect(list.map((o) => o.id)).toEqual([first.id, second.id])
    expect(list[0].status).toBe('EXPIRED')
    expect(list[1].status).toBe('SENT')
    // The card never carries the hash or the pseudonymous keys.
    expect(list[0]).not.toHaveProperty('contentHash')
    expect(list[0]).not.toHaveProperty('subjectId')
    expect(list[0]).not.toHaveProperty('counselorId')
  })

  it('REGRESSION: a non-participant gets nothing', async () => {
    await createOffer(input())
    expect(await listThreadOffers(conversationId, other.id)).toEqual([])
  })
})
