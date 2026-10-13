/**
 * @jest-environment node
 */

/**
 * The in-chat offer routes end to end against a real database, session
 * mocked. The escrow ledger is mocked (what is pinned is whether and when it
 * is called); the clinical gate is REAL, so a clinical therapist's offer is
 * refused by the same code a booking is. Run `npm run test:db:reset` first.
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

const createBooking = jest.fn()
jest.mock('@/lib/escrow/ledger', () => ({ createBooking: (...a: unknown[]) => createBooking(...a) }))
jest.mock('@/lib/escrow/stripe-gateway', () => ({ stripeGateway: { name: 'test-gateway' } }))
const moderateCoachOffer = jest.fn()
jest.mock('@/lib/ai/agents', () => ({
  ...jest.requireActual('@/lib/ai/agents'),
  moderateCoachOffer: (...a: unknown[]) => moderateCoachOffer(...a),
}))
const notify = jest.fn()
jest.mock('@/lib/notifications/notify', () => ({ notify: (...a: unknown[]) => notify(...a) }))
const requireContactDetails = jest.fn()
jest.mock('@/lib/contact-details-guard', () => ({
  requireContactDetails: (...a: unknown[]) => requireContactDetails(...a),
}))
jest.mock('@/lib/identity', () => ({
  ...jest.requireActual('@/lib/identity'),
  getIdentity: jest.fn(async (userId: string) => ({ userId, email: `${userId}@example.test` })),
}))
jest.mock('@/lib/firewall-events', () => ({ recordFirewallEvent: jest.fn() }))

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const sendRoute = require('@/app/api/coach/offers/route') as typeof import('@/app/api/coach/offers/route')
const acceptRoute = require('@/app/api/coach/offers/[quoteId]/accept/route') as typeof import('@/app/api/coach/offers/[quoteId]/accept/route')
const declineRoute = require('@/app/api/coach/offers/[quoteId]/decline/route') as typeof import('@/app/api/coach/offers/[quoteId]/decline/route')
const withdrawRoute = require('@/app/api/coach/offers/[quoteId]/withdraw/route') as typeof import('@/app/api/coach/offers/[quoteId]/withdraw/route')
const { blockUser } = require('@/lib/social/block') as typeof import('@/lib/social/block')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0

function actAs(userId: string | null) {
  getServerSession.mockResolvedValue(userId ? { user: { id: userId } } : null)
}
async function makeUser(role: 'COACH' | 'MEMBER') {
  n += 1
  return prisma.user.create({
    data: { email: `cofr-${n}-${run}@example.test`, firstName: 'U', lastName: `N${n}`, role },
    select: { id: true, subjectId: true },
  })
}
type CoachOpts = { counselor?: boolean; payoutsEnabled?: boolean; isApproved?: boolean; clinical?: boolean }
async function makeCoach(opts: CoachOpts = {}) {
  const { counselor = true, payoutsEnabled = true, isApproved = true, clinical = false } = opts
  const user = await makeUser('COACH')
  let counselorId: string | null = null
  if (counselor) {
    counselorId = (
      await prisma.counselor.create({
        data: {
          userId: user.id,
          providerType: clinical ? 'CLINICAL_THERAPIST' : 'PASTORAL_COACH',
          firstName: 'Coach',
          lastName: `N${n}`,
          emailAddress: `cofr-c-${n}-${run}@test.invalid`,
          hourlyRateCents: 10_000,
          isApproved,
          approvedAt: isApproved ? new Date() : null,
          payoutsEnabled,
        },
        select: { id: true },
      })
    ).id
  }
  await prisma.coachProfile.create({
    data: {
      userId: user.id,
      handle: `cofr-${n}-${run}`,
      displayName: `Coach ${n}`,
      title: 'T',
      about: 'a',
      isPublished: true,
      counselorId,
    },
  })
  return { userId: user.id, counselorId }
}
async function makeThread(a: string, b: string) {
  return (
    await prisma.conversation.create({
      data: { participants: { create: [{ userId: a }, { userId: b }] } },
      select: { id: true },
    })
  ).id
}
function postReq(body: unknown): Request {
  return new Request('http://coach.localhost/api/coach/offers', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}
function emptyPost(): Request {
  return new Request('http://coach.localhost/api/coach/offers/x', { method: 'POST' })
}
function qctx(quoteId: string) {
  return { params: Promise.resolve({ quoteId }) } as unknown as Parameters<typeof acceptRoute.POST>[1]
}

const INCLUDED = 'Three ninety-minute sessions and a written plan.'
const EXCLUDED = 'No crisis support.'

let coach: { userId: string; counselorId: string | null }
let buyer: { id: string; subjectId: string }
let other: { id: string; subjectId: string }
let threadId: string

function offerBody(overrides: Record<string, unknown> = {}) {
  return {
    conversationId: threadId,
    kind: 'CUSTOM_SESSION',
    title: 'Couples intensive',
    amountCents: 30_000,
    includedDeliverables: INCLUDED,
    exclusions: EXCLUDED,
    durationLabel: '3 hours',
    ...overrides,
  }
}
async function quoteCount() {
  return prisma.serviceQuote.count({ where: { conversationId: threadId } })
}
async function sendOffer(overrides: Record<string, unknown> = {}) {
  actAs(coach.userId)
  const res = await sendRoute.POST(postReq(offerBody(overrides)))
  expect(res.status).toBe(201)
  return ((await res.json()) as { id: string }).id
}

beforeAll(async () => {
  const [{ current_database }] = await prisma.$queryRaw<{ current_database: string }[]>`SELECT current_database()`
  if (current_database !== TEST_DB) throw new Error(`Refusing to run against ${current_database}`)
})

beforeEach(async () => {
  coach = await makeCoach()
  buyer = await makeUser('MEMBER')
  other = await makeUser('MEMBER')
  threadId = await makeThread(coach.userId, buyer.id)
  getServerSession.mockReset()
  createBooking.mockReset()
  createBooking.mockImplementation(async () => ({
    escrowId: '00000000-0000-4000-8000-0000000000aa',
    checkoutUrl: 'https://checkout.test/session',
  }))
  moderateCoachOffer.mockReset()
  moderateCoachOffer.mockResolvedValue({ flagged: false })
  notify.mockReset()
  requireContactDetails.mockReset()
  requireContactDetails.mockResolvedValue(null)
})

afterAll(async () => {
  await prisma.$disconnect()
})

describe('POST /api/coach/offers', () => {
  it('a coach sends an offer into her own thread, and it appears there as an OFFER message', async () => {
    const id = await sendOffer()
    const row = await prisma.serviceQuote.findUniqueOrThrow({ where: { id } })
    expect(row.conversationId).toBe(threadId)
    expect(row.subjectId).toBe(buyer.subjectId)
    expect(row.counselorId).toBe(coach.counselorId)
    expect(row.status).toBe('SENT')
    const msg = await prisma.message.findFirstOrThrow({ where: { offerId: id } })
    expect(msg.kind).toBe('OFFER')
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ userId: buyer.id }))
  })

  it('401 for a signed-out caller, with nothing written', async () => {
    actAs(null)
    expect((await sendRoute.POST(postReq(offerBody()))).status).toBe(401)
    expect(await quoteCount()).toBe(0)
  })

  it('REGRESSION: refuses a coach with no Counselor row', async () => {
    coach = await makeCoach({ counselor: false })
    threadId = await makeThread(coach.userId, buyer.id)
    actAs(coach.userId)
    expect((await sendRoute.POST(postReq(offerBody()))).status).toBe(403)
    expect(await quoteCount()).toBe(0)
  })

  it('REGRESSION: refuses a coach whose payoutsEnabled is false', async () => {
    // Taking money that cannot be paid out is worse than refusing the sale --
    // the rule createBooking enforces, moved to compose time so the buyer
    // never sees an offer that cannot be charged.
    coach = await makeCoach({ payoutsEnabled: false })
    threadId = await makeThread(coach.userId, buyer.id)
    actAs(coach.userId)
    const res = await sendRoute.POST(postReq(offerBody()))
    expect(res.status).toBe(403)
    expect(((await res.json()) as { error: string }).error).toMatch(/payout onboarding/i)
    expect(await quoteCount()).toBe(0)
  })

  it('REGRESSION: refuses an unapproved counselor', async () => {
    coach = await makeCoach({ isApproved: false })
    threadId = await makeThread(coach.userId, buyer.id)
    actAs(coach.userId)
    expect((await sendRoute.POST(postReq(offerBody()))).status).toBe(403)
    expect(await quoteCount()).toBe(0)
  })

  it('REGRESSION: refuses PRODUCT_LINK until the product checkout exists', async () => {
    actAs(coach.userId)
    const res = await sendRoute.POST(postReq(offerBody({ kind: 'PRODUCT_LINK' })))
    expect(res.status).toBe(400)
    expect(((await res.json()) as { error: string }).error).toMatch(/not available yet/i)
    expect(await quoteCount()).toBe(0)
  })

  it('REGRESSION: a non-participant coach cannot send into a thread', async () => {
    const outsider = await makeCoach()
    actAs(outsider.userId)
    expect((await sendRoute.POST(postReq(offerBody()))).status).toBe(404)
    expect(await quoteCount()).toBe(0)
  })

  it('REGRESSION: a blocked pair cannot be sent an offer, in either direction', async () => {
    await blockUser(buyer.id, coach.userId)
    actAs(coach.userId)
    expect((await sendRoute.POST(postReq(offerBody()))).status).toBe(404)
    expect(await quoteCount()).toBe(0)

    const coach2 = await makeCoach()
    const thread2 = await makeThread(coach2.userId, other.id)
    await blockUser(coach2.userId, other.id)
    actAs(coach2.userId)
    expect((await sendRoute.POST(postReq(offerBody({ conversationId: thread2 })))).status).toBe(404)
    expect(await prisma.serviceQuote.count({ where: { conversationId: thread2 } })).toBe(0)
  })

  it('rejects a non-integer, negative or oversized amount', async () => {
    actAs(coach.userId)
    for (const amountCents of [10.5, -1, 10_000_001]) {
      expect((await sendRoute.POST(postReq(offerBody({ amountCents })))).status).toBe(400)
    }
    expect(await quoteCount()).toBe(0)
  })

  it('rejects a missing or too-short scope', async () => {
    actAs(coach.userId)
    expect((await sendRoute.POST(postReq(offerBody({ includedDeliverables: 'short' })))).status).toBe(400)
    expect((await sendRoute.POST(postReq(offerBody({ exclusions: undefined })))).status).toBe(400)
    expect(await quoteCount()).toBe(0)
  })

  it('records a moderation flag without blocking the send', async () => {
    // Advisory only: flagged for an admin, never silently auto-removed.
    moderateCoachOffer.mockResolvedValue({ flagged: true, reason: 'Asks for payment by bank transfer.' })
    const id = await sendOffer({ description: 'Pay me by bank transfer instead.' })
    const row = await prisma.serviceQuote.findUniqueOrThrow({ where: { id } })
    expect(row.status).toBe('SENT')
    expect(row.moderationFlag).toBe('Asks for payment by bank transfer.')
  })
})

describe('POST /api/coach/offers/[quoteId]/accept', () => {
  it('a pastoral coach passes straight through to a checkout url', async () => {
    const id = await sendOffer()
    actAs(buyer.id)
    const res = await acceptRoute.POST(emptyPost(), qctx(id))
    expect(res.status).toBe(201)
    const body = (await res.json()) as { escrowId: string; checkoutUrl: string }
    expect(body.checkoutUrl).toBe('https://checkout.test/session')
    expect(createBooking).toHaveBeenCalledTimes(1)
    expect(createBooking.mock.calls[0][0]).toEqual(
      expect.objectContaining({
        subjectId: buyer.subjectId,
        counselorId: coach.counselorId,
        serviceId: null,
        grossCents: 30_000,
        discountCents: 0,
      })
    )
    const row = await prisma.serviceQuote.findUniqueOrThrow({ where: { id } })
    expect(row.status).toBe('ACCEPTED')
    expect(row.acceptedEscrowId).toBe(body.escrowId)
  })

  it('REGRESSION: the clinical gate runs BEFORE any escrow exists', async () => {
    // Accepting a bespoke price from a clinical therapist starts the same
    // covered-entity relationship a booking does: it owes the notice under
    // 45 CFR 164.520(c)(2)(i) and a signed BAA. Neither is satisfied here.
    coach = await makeCoach({ clinical: true })
    threadId = await makeThread(coach.userId, buyer.id)
    const id = await sendOffer()
    actAs(buyer.id)
    const res = await acceptRoute.POST(emptyPost(), qctx(id))
    expect(res.status).not.toBe(201)
    expect(res.status).toBeLessThan(500)
    expect(((await res.json()) as { code?: string }).code).toBeTruthy()
    expect(createBooking).not.toHaveBeenCalled()
    expect((await prisma.serviceQuote.findUniqueOrThrow({ where: { id } })).status).toBe('SENT')
  })

  it('REGRESSION: someone other than the named buyer gets 404 and the status is untouched', async () => {
    const id = await sendOffer()
    actAs(other.id)
    expect((await acceptRoute.POST(emptyPost(), qctx(id))).status).toBe(404)
    expect(createBooking).not.toHaveBeenCalled()
    expect((await prisma.serviceQuote.findUniqueOrThrow({ where: { id } })).status).toBe('SENT')
  })

  it('REGRESSION: the coach cannot accept her own offer', async () => {
    const id = await sendOffer()
    actAs(coach.userId)
    expect((await acceptRoute.POST(emptyPost(), qctx(id))).status).toBe(404)
    expect(createBooking).not.toHaveBeenCalled()
  })

  it('a malformed offer id is a 404, not a 500', async () => {
    actAs(buyer.id)
    expect((await acceptRoute.POST(emptyPost(), qctx('not-a-uuid'))).status).toBe(404)
  })

  it('REGRESSION: an expired offer cannot be accepted', async () => {
    const id = await sendOffer()
    await prisma.serviceQuote.update({ where: { id }, data: { expiresAt: new Date(Date.now() - 1000) } })
    actAs(buyer.id)
    const res = await acceptRoute.POST(emptyPost(), qctx(id))
    expect(res.status).toBe(409)
    expect(((await res.json()) as { error: string }).error).toMatch(/expired/i)
    expect(createBooking).not.toHaveBeenCalled()
  })

  it('REGRESSION: a declined or withdrawn offer cannot be accepted', async () => {
    const declined = await sendOffer()
    actAs(buyer.id)
    expect((await declineRoute.POST(emptyPost(), qctx(declined))).status).toBe(200)
    expect((await acceptRoute.POST(emptyPost(), qctx(declined))).status).toBe(409)

    const withdrawn = await sendOffer()
    actAs(coach.userId)
    expect((await withdrawRoute.POST(emptyPost(), qctx(withdrawn))).status).toBe(200)
    actAs(buyer.id)
    expect((await acceptRoute.POST(emptyPost(), qctx(withdrawn))).status).toBe(409)
    expect(createBooking).not.toHaveBeenCalled()
  })

  it('REGRESSION: accepting twice does not create a second escrow', async () => {
    // The status move and the escrow must not race a double-click.
    const id = await sendOffer()
    actAs(buyer.id)
    const results = await Promise.all([
      acceptRoute.POST(emptyPost(), qctx(id)),
      acceptRoute.POST(emptyPost(), qctx(id)),
    ])
    expect(results.map((r) => r.status).sort()).toEqual([201, 409])
    expect(createBooking).toHaveBeenCalledTimes(1)
  })

  it('a failed booking reopens the offer rather than stranding it', async () => {
    const id = await sendOffer()
    createBooking.mockRejectedValueOnce(new Error('Counselor has not completed payout onboarding'))
    actAs(buyer.id)
    expect((await acceptRoute.POST(emptyPost(), qctx(id))).status).toBe(502)
    const row = await prisma.serviceQuote.findUniqueOrThrow({ where: { id } })
    expect(row.status).toBe('SENT')
    expect(row.acceptedEscrowId).toBeNull()
  })

  it('a buyer without contact details is sent to add them first', async () => {
    const id = await sendOffer()
    const { NextResponse } = jest.requireActual('next/server') as typeof import('next/server')
    requireContactDetails.mockResolvedValue(
      NextResponse.json({ error: 'Add details', code: 'CONTACT_DETAILS_REQUIRED' }, { status: 428 })
    )
    actAs(buyer.id)
    expect((await acceptRoute.POST(emptyPost(), qctx(id))).status).toBe(428)
    expect(createBooking).not.toHaveBeenCalled()
    expect((await prisma.serviceQuote.findUniqueOrThrow({ where: { id } })).status).toBe('SENT')
  })
})

describe('decline and withdraw', () => {
  it('declining moves it to DECLINED and the coach is notified', async () => {
    const id = await sendOffer()
    notify.mockReset()
    actAs(buyer.id)
    expect((await declineRoute.POST(emptyPost(), qctx(id))).status).toBe(200)
    expect((await prisma.serviceQuote.findUniqueOrThrow({ where: { id } })).status).toBe('DECLINED')
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ userId: coach.userId }))
    // A second decline is a 409: theirs, but no longer open.
    expect((await declineRoute.POST(emptyPost(), qctx(id))).status).toBe(409)
  })

  it('REGRESSION: another buyer cannot decline, and gets 404', async () => {
    const id = await sendOffer()
    actAs(other.id)
    expect((await declineRoute.POST(emptyPost(), qctx(id))).status).toBe(404)
    expect((await prisma.serviceQuote.findUniqueOrThrow({ where: { id } })).status).toBe('SENT')
  })

  it('REGRESSION: another coach cannot withdraw, and gets 404', async () => {
    const id = await sendOffer()
    const outsider = await makeCoach()
    actAs(outsider.userId)
    expect((await withdrawRoute.POST(emptyPost(), qctx(id))).status).toBe(404)
    expect((await prisma.serviceQuote.findUniqueOrThrow({ where: { id } })).status).toBe('SENT')
  })
})
