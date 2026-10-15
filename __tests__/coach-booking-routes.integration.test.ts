/**
 * @jest-environment node
 */

/**
 * Slice 20b Task 4: client self-booking HTTP routes end to end against a real
 * Postgres, with the session mocked. Proves the authorization boundary at the
 * route: public slots expose times only, /book needs a session and a future
 * start, the payment-link route rejects non-http(s) URLs and posts a TEXT
 * message into the booker's direct conversation, confirm/decline are
 * coach-gated (cross-coach -> 404) and withdraw is booker-gated.
 *
 * DATABASE_URL is repointed at myvow_test before anything importing @/lib/prisma
 * is required. Run `npm run test:db:reset` first.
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

const notify = jest.fn().mockResolvedValue(undefined)
jest.mock('@/lib/notifications/notify', () => ({
  notify: (...a: unknown[]) => notify(...a),
  notifyMany: jest.fn(),
}))

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const slotsRoute = require('@/app/api/coach/[handle]/slots/route') as typeof import('@/app/api/coach/[handle]/slots/route')
const bookRoute = require('@/app/api/coach/[handle]/book/route') as typeof import('@/app/api/coach/[handle]/book/route')
const listRoute = require('@/app/api/coach/schedule/booking-requests/route') as typeof import('@/app/api/coach/schedule/booking-requests/route')
const confirmRoute = require('@/app/api/coach/schedule/booking-requests/[id]/confirm/route') as typeof import('@/app/api/coach/schedule/booking-requests/[id]/confirm/route')
const declineRoute = require('@/app/api/coach/schedule/booking-requests/[id]/decline/route') as typeof import('@/app/api/coach/schedule/booking-requests/[id]/decline/route')
const paymentLinkRoute = require('@/app/api/coach/schedule/booking-requests/[id]/payment-link/route') as typeof import('@/app/api/coach/schedule/booking-requests/[id]/payment-link/route')
const withdrawRoute = require('@/app/api/client/booking-requests/[id]/withdraw/route') as typeof import('@/app/api/client/booking-requests/[id]/withdraw/route')
const { blockUser } = require('@/lib/social/block') as typeof import('@/lib/social/block')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0

// Monday 2026-12-07 (EST, UTC-5): 09:00 local = 14:00Z, 10:00 local = 15:00Z.
const M0900 = '2026-12-07T14:00:00.000Z'
const M1000 = '2026-12-07T15:00:00.000Z'

function actAs(userId: string | null) {
  getServerSession.mockResolvedValue(userId ? { user: { id: userId } } : null)
}

async function makeCoach() {
  n += 1
  const user = await prisma.user.create({
    data: { email: `bkr-coach-${n}-${run}@example.test`, firstName: 'Co', lastName: `${n}`, displayName: `Coach ${n}`, role: 'COACH' },
    select: { id: true },
  })
  const profile = await prisma.coachProfile.create({
    data: { userId: user.id, handle: `bkr-${n}-${run}`, displayName: `Coach ${n}`, title: 'T', about: 'a', isPublished: true },
    select: { id: true, handle: true },
  })
  const service = await prisma.coachService.create({
    data: { profileId: profile.id, title: 'Intro Session', durationMinutes: 60 },
    select: { id: true },
  })
  await prisma.coachAvailability.create({
    data: { coachUserId: user.id, dayOfWeek: 1, startMinutes: 9 * 60, endMinutes: 11 * 60, timezone: 'America/New_York' },
  })
  return { userId: user.id, handle: profile.handle, serviceId: service.id }
}

async function makeMember(tag: string) {
  n += 1
  const user = await prisma.user.create({
    data: { email: `bkr-${tag}-${n}-${run}@example.test`, firstName: 'M', lastName: tag, displayName: `Member ${tag}`, role: 'MEMBER' },
    select: { id: true },
  })
  return user.id
}

const params = <T extends Record<string, string>>(o: T) => ({ params: Promise.resolve(o) })

function post(body: unknown): Request {
  return new Request('http://coach.localhost/api', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

async function book(coach: { handle: string; serviceId: string }, startAt: string) {
  return bookRoute.POST(post({ serviceId: coach.serviceId, startAt }), params({ handle: coach.handle }))
}

async function pendingRequest(coach: { handle: string; serviceId: string }, clientId: string, startAt = M0900) {
  actAs(clientId)
  const res = await book(coach, startAt)
  expect(res.status).toBe(201)
  return (await res.json()).id as string
}

describe('GET /api/coach/[handle]/slots (public)', () => {
  it('returns open slot times with no client identity, without a session', async () => {
    const coach = await makeCoach()
    const client = await makeMember('slotclient')
    await pendingRequest(coach, client, M0900) // 09:00 now taken

    actAs(null)
    const url = `http://coach.localhost/api/coach/${coach.handle}/slots?serviceId=${coach.serviceId}&from=2026-12-07T00:00:00Z&to=2026-12-08T00:00:00Z`
    const res = await slotsRoute.GET(new Request(url), params({ handle: coach.handle }))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.slots.map((s: { startAt: string }) => s.startAt)).toEqual([M1000])
    expect(Object.keys(body.slots[0]).sort()).toEqual(['endAt', 'startAt'])
    expect(JSON.stringify(body)).not.toMatch(/client|note|email/i)
  })

  it('404s an unknown or unpublished coach and 400s a bad range', async () => {
    const coach = await makeCoach()
    await prisma.coachProfile.update({ where: { userId: coach.userId }, data: { isPublished: false } })
    actAs(null)
    const url = (h: string, q = 'from=2026-12-07T00:00:00Z&to=2026-12-08T00:00:00Z') =>
      new Request(`http://coach.localhost/api/coach/${h}/slots?serviceId=${coach.serviceId}&${q}`)
    expect((await slotsRoute.GET(url(coach.handle), params({ handle: coach.handle }))).status).toBe(404)
    expect((await slotsRoute.GET(url('nobody-here'), params({ handle: 'nobody-here' }))).status).toBe(404)

    await prisma.coachProfile.update({ where: { userId: coach.userId }, data: { isPublished: true } })
    expect((await slotsRoute.GET(url(coach.handle, 'from=garbage&to=x'), params({ handle: coach.handle }))).status).toBe(400)
  })

  it('clamps the range to 60 days', async () => {
    const coach = await makeCoach()
    actAs(null)
    // A Monday ~ 4 months out must NOT be returned when from is 2026-12-07 and to is a year later.
    const url = `http://coach.localhost/api/x?serviceId=${coach.serviceId}&from=2026-12-07T00:00:00Z&to=2027-12-07T00:00:00Z`
    const res = await slotsRoute.GET(new Request(url), params({ handle: coach.handle }))
    expect(res.status).toBe(200)
    const { slots } = await res.json()
    const last = Math.max(...slots.map((s: { startAt: string }) => new Date(s.startAt).getTime()))
    expect(last).toBeLessThanOrEqual(new Date('2026-12-07T00:00:00Z').getTime() + 60 * 86_400_000)
    expect(slots.length).toBeGreaterThan(2)
  })
})

describe('POST /api/coach/[handle]/book', () => {
  it('401s with no session', async () => {
    const coach = await makeCoach()
    actAs(null)
    expect((await book(coach, M0900)).status).toBe(401)
  })

  it('400s a start time in the past', async () => {
    const coach = await makeCoach()
    const client = await makeMember('past')
    actAs(client)
    const res = await book(coach, '2020-01-06T14:00:00.000Z')
    expect(res.status).toBe(400)
  })

  it('400s a missing service or bad body', async () => {
    const coach = await makeCoach()
    const client = await makeMember('bad')
    actAs(client)
    expect((await bookRoute.POST(post({ startAt: M0900 }), params({ handle: coach.handle }))).status).toBe(400)
    expect((await bookRoute.POST(post({ serviceId: coach.serviceId, startAt: 'nope' }), params({ handle: coach.handle }))).status).toBe(400)
  })

  it('201s an open slot with the request id, then 409s the same slot', async () => {
    const coach = await makeCoach()
    const client = await makeMember('open')
    actAs(client)
    const res = await bookRoute.POST(
      post({ serviceId: coach.serviceId, startAt: M0900, note: 'hello', clientTimezone: 'America/Chicago' }),
      params({ handle: coach.handle })
    )
    expect(res.status).toBe(201)
    const { id } = await res.json()
    const row = await prisma.bookingRequest.findUniqueOrThrow({ where: { id } })
    expect(row.clientUserId).toBe(client)
    expect(row.status).toBe('PENDING')
    expect(row.note).toBe('hello')

    const other = await makeMember('open2')
    actAs(other)
    expect((await book(coach, M0900)).status).toBe(409)
  })

  it('404s an unknown coach handle', async () => {
    const client = await makeMember('nocoach')
    actAs(client)
    const res = await bookRoute.POST(post({ serviceId: 'x', startAt: M0900 }), params({ handle: 'no-such-coach' }))
    expect(res.status).toBe(404)
  })
})

describe('coach booking-request routes', () => {
  it('lists only the signed-in coach requests; 403 for a non-coach', async () => {
    const coach = await makeCoach()
    const other = await makeCoach()
    const client = await makeMember('list')
    const id = await pendingRequest(coach, client)

    actAs(coach.userId)
    const mine = await (await listRoute.GET(new Request('http://x/api?status=PENDING'))).json()
    expect(mine.requests.map((r: { id: string }) => r.id)).toContain(id)

    actAs(other.userId)
    const theirs = await (await listRoute.GET(new Request('http://x/api'))).json()
    expect(theirs.requests.map((r: { id: string }) => r.id)).not.toContain(id)

    actAs(client)
    expect((await listRoute.GET(new Request('http://x/api'))).status).toBe(403)
    actAs(null)
    expect((await listRoute.GET(new Request('http://x/api'))).status).toBe(401)
    actAs(coach.userId)
    expect((await listRoute.GET(new Request('http://x/api?status=BOGUS'))).status).toBe(400)
  })

  it('confirm converts to an appointment; another coach gets 404; a non-coach 403', async () => {
    const coach = await makeCoach()
    const other = await makeCoach()
    const client = await makeMember('confirm')
    const id = await pendingRequest(coach, client)

    actAs(other.userId)
    expect((await confirmRoute.POST(post({}), params({ id }))).status).toBe(404)
    actAs(client)
    expect((await confirmRoute.POST(post({}), params({ id }))).status).toBe(403)

    actAs(coach.userId)
    const res = await confirmRoute.POST(post({}), params({ id }))
    expect(res.status).toBe(200)
    const row = await prisma.bookingRequest.findUniqueOrThrow({ where: { id } })
    expect(row.status).toBe('CONFIRMED')
    expect(row.appointmentId).toBeTruthy()
  })

  it('decline is coach-gated; another coach gets 404', async () => {
    const coach = await makeCoach()
    const other = await makeCoach()
    const client = await makeMember('decline')
    const id = await pendingRequest(coach, client)

    actAs(other.userId)
    expect((await declineRoute.POST(post({}), params({ id }))).status).toBe(404)
    actAs(coach.userId)
    expect((await declineRoute.POST(post({}), params({ id }))).status).toBe(200)
    expect((await prisma.bookingRequest.findUniqueOrThrow({ where: { id } })).status).toBe('DECLINED')
    // Already decided -> not found again.
    expect((await declineRoute.POST(post({}), params({ id }))).status).toBe(404)
  })
})

describe('POST .../booking-requests/[id]/payment-link', () => {
  it('400s javascript:, data:, blank and missing urls', async () => {
    const coach = await makeCoach()
    const client = await makeMember('paybad')
    const id = await pendingRequest(coach, client)
    actAs(coach.userId)
    for (const url of ['javascript:alert(1)', 'data:text/html,<b>x</b>', '', '   ', 'not a url']) {
      expect((await paymentLinkRoute.POST(post({ url }), params({ id }))).status).toBe(400)
    }
    expect((await paymentLinkRoute.POST(post({}), params({ id }))).status).toBe(400)
    expect(await prisma.message.count({ where: { senderId: coach.userId, body: { contains: 'Payment link' } } })).toBe(0)
  })

  it('posts a TEXT message with the url into the booker conversation', async () => {
    const coach = await makeCoach()
    const client = await makeMember('payok')
    const id = await pendingRequest(coach, client)
    actAs(coach.userId)
    const res = await paymentLinkRoute.POST(post({ url: 'https://pay.example.test/inv/123' }), params({ id }))
    expect(res.status).toBe(200)

    const convo = await prisma.conversation.findFirstOrThrow({
      where: { groupId: null, AND: [{ participants: { some: { userId: coach.userId } } }, { participants: { some: { userId: client } } }] },
      include: { participants: true },
    })
    expect(convo.participants.map((p) => p.userId).sort()).toEqual([client, coach.userId].sort())
    const msgs = await prisma.message.findMany({ where: { conversationId: convo.id } })
    expect(msgs).toHaveLength(1)
    expect(msgs[0].kind).toBe('TEXT')
    expect(msgs[0].senderId).toBe(coach.userId)
    expect(msgs[0].body).toBe('Payment link: https://pay.example.test/inv/123')

    // Second send reuses the same conversation.
    expect((await paymentLinkRoute.POST(post({ url: 'https://pay.example.test/inv/124' }), params({ id }))).status).toBe(200)
    expect(await prisma.message.count({ where: { conversationId: convo.id } })).toBe(2)
  })

  it('404s another coach and a non-coach 403', async () => {
    const coach = await makeCoach()
    const other = await makeCoach()
    const client = await makeMember('paygate')
    const id = await pendingRequest(coach, client)
    actAs(other.userId)
    expect((await paymentLinkRoute.POST(post({ url: 'https://pay.example.test/x' }), params({ id }))).status).toBe(404)
    actAs(client)
    expect((await paymentLinkRoute.POST(post({ url: 'https://pay.example.test/x' }), params({ id }))).status).toBe(403)
  })

  it('409s (no message) for a DECLINED or WITHDRAWN request, but 200s a CONFIRMED one', async () => {
    const coach = await makeCoach()
    const declinedClient = await makeMember('paydeclined')
    const withdrawnClient = await makeMember('paywithdrawn')
    const confirmedClient = await makeMember('payconfirmed')
    const declinedId = await pendingRequest(coach, declinedClient, M0900)
    const withdrawnId = await pendingRequest(coach, withdrawnClient, M1000)

    actAs(coach.userId)
    expect((await declineRoute.POST(post({}), params({ id: declinedId }))).status).toBe(200)
    actAs(withdrawnClient)
    expect((await withdrawRoute.POST(post({}), params({ id: withdrawnId }))).status).toBe(200)

    actAs(coach.userId)
    for (const id of [declinedId, withdrawnId]) {
      const res = await paymentLinkRoute.POST(post({ url: 'https://pay.example.test/dead' }), params({ id }))
      expect(res.status).toBe(409)
    }
    expect(await prisma.message.count({ where: { senderId: coach.userId, body: { contains: 'pay.example.test/dead' } } })).toBe(0)

    // A CONFIRMED request (slot reopened by the dead ones) is still allowed.
    const confirmedId = await pendingRequest(coach, confirmedClient, M0900)
    actAs(coach.userId)
    expect((await confirmRoute.POST(post({}), params({ id: confirmedId }))).status).toBe(200)
    const res = await paymentLinkRoute.POST(post({ url: 'https://pay.example.test/live' }), params({ id: confirmedId }))
    expect(res.status).toBe(200)
    expect(await prisma.message.count({ where: { senderId: coach.userId, body: { contains: 'pay.example.test/live' } } })).toBe(1)
  })

  it('404s (no message) when either side has blocked the other', async () => {
    const coach = await makeCoach()
    const client = await makeMember('payblock')
    const id = await pendingRequest(coach, client)
    await blockUser(client, coach.userId)
    actAs(coach.userId)
    const res = await paymentLinkRoute.POST(post({ url: 'https://pay.example.test/x' }), params({ id }))
    expect(res.status).toBe(404)
    expect(await prisma.message.count({ where: { senderId: coach.userId, body: { contains: 'pay.example.test' } } })).toBe(0)
  })
})

describe('POST /api/client/booking-requests/[id]/withdraw', () => {
  it('lets the booker withdraw; a different user gets 404; signed-out 401', async () => {
    const coach = await makeCoach()
    const client = await makeMember('wd')
    const stranger = await makeMember('wdstranger')
    const id = await pendingRequest(coach, client)

    actAs(null)
    expect((await withdrawRoute.POST(post({}), params({ id }))).status).toBe(401)
    actAs(stranger)
    expect((await withdrawRoute.POST(post({}), params({ id }))).status).toBe(404)
    actAs(coach.userId)
    expect((await withdrawRoute.POST(post({}), params({ id }))).status).toBe(404)

    actAs(client)
    expect((await withdrawRoute.POST(post({}), params({ id }))).status).toBe(200)
    expect((await prisma.bookingRequest.findUniqueOrThrow({ where: { id } })).status).toBe('WITHDRAWN')
    // The slot is free again.
    const again = await makeMember('wd2')
    actAs(again)
    expect((await book(coach, M0900)).status).toBe(201)
  })
})

// Releases this file's Prisma pool, as the other integration suites do. Suites
// share one worker, so a pool left open here stays open for the rest of the
// run; eighteen such files peaked at 108 connections against Postgres's
// default max_connections of 100, which is why suites failed intermittently
// with "too many clients already" and the failing set moved between runs.
afterAll(async () => {
  await prisma.$disconnect()
})
