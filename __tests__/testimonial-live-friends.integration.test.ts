/**
 * @jest-environment node
 */

/**
 * Slice 18b fix: the invite picker must list MUTUAL friends (the people the
 * invite gate accepts), not the discovery pool, which excludes everyone the
 * caller follows. Real Postgres (myvow_test).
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

let currentSession: any = null
jest.mock('next-auth', () => ({ getServerSession: jest.fn(async () => currentSession) }))
jest.mock('@/lib/notifications/notify', () => ({
  notify: jest.fn(async () => undefined),
  notifyMany: jest.fn(async () => undefined),
}))

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const friendsRoute = require('@/app/api/testimonials/live/friends/route') as typeof import('@/app/api/testimonials/live/friends/route')
const discover = require('@/app/api/friends/discover/route') as typeof import('@/app/api/friends/discover/route')
const invite = require('@/app/api/testimonials/live/[id]/invite/route') as typeof import('@/app/api/testimonials/live/[id]/invite/route')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

async function makeUser(tag: string) {
  return prisma.user.create({
    data: {
      email: `tlf-${tag}-${run}@example.test`,
      firstName: 'Tlf',
      lastName: `Legal${tag}`,
      role: 'MEMBER',
      displayName: `Pen ${tag}`,
    },
    select: { id: true, email: true },
  })
}
type U = { id: string; email: string }
function as(user: U | null) {
  currentSession = user ? { user: { email: user.email } } : null
}
const follow = (a: string, b: string) => prisma.follow.create({ data: { followerId: a, followingId: b } })

beforeAll(async () => {
  const rows = (await prisma.$queryRawUnsafe('SELECT current_database()')) as { current_database: string }[]
  if (rows[0].current_database !== TEST_DB) throw new Error(`connected to ${rows[0].current_database}`)
})
afterAll(async () => {
  await prisma.$disconnect()
})

describe('GET /api/testimonials/live/friends', () => {
  it('401 when signed out', async () => {
    as(null)
    expect((await friendsRoute.GET()).status).toBe(401)
  })

  it('lists only mutual, unblocked friends, with public displayName only', async () => {
    const me = await makeUser('me')
    const mutual = await makeUser('mutual')
    const oneWayOut = await makeUser('out') // I follow them only
    const oneWayIn = await makeUser('in') // they follow me only
    const blocked = await makeUser('blocked') // mutual but I blocked them
    const blockedMe = await makeUser('blockedme') // mutual but they blocked me
    const stranger = await makeUser('stranger')
    await follow(me.id, mutual.id)
    await follow(mutual.id, me.id)
    await follow(me.id, oneWayOut.id)
    await follow(oneWayIn.id, me.id)
    await follow(me.id, blocked.id)
    await follow(blocked.id, me.id)
    await prisma.block.create({ data: { blockerId: me.id, blockedId: blocked.id } })
    await follow(me.id, blockedMe.id)
    await follow(blockedMe.id, me.id)
    await prisma.block.create({ data: { blockerId: blockedMe.id, blockedId: me.id } })

    as(me)
    const res = await friendsRoute.GET()
    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json.friends).toEqual([{ id: mutual.id, displayName: 'Pen mutual' }])
    const ids = json.friends.map((f: { id: string }) => f.id)
    for (const x of [oneWayOut, oneWayIn, blocked, blockedMe, stranger]) expect(ids).not.toContain(x.id)
    expect(JSON.stringify(json)).not.toMatch(/example\.test|Legal/)
  })

  it('a mutual friend is offered AND inviting them creates the invite row (the discover pool would not offer them)', async () => {
    const host = await makeUser('host')
    const friend = await makeUser('friend')
    await follow(host.id, friend.id)
    await follow(friend.id, host.id)
    const session = await prisma.testimonialLiveSession.create({ data: { hostUserId: host.id, status: 'LIVE' as never } })

    as(host)
    // Old source: discover excludes everyone the host follows, so the friend is absent.
    const discovered = await (await discover.GET()).json()
    expect(discovered.people.map((p: { id: string }) => p.id)).not.toContain(friend.id)

    // New source offers the friend...
    const offered = (await (await friendsRoute.GET()).json()).friends.map((f: { id: string }) => f.id)
    expect(offered).toContain(friend.id)

    // ...and inviting that person really lands an invite.
    const res = await invite.POST(
      new Request('http://x/i', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ userId: friend.id }),
      }) as never,
      { params: Promise.resolve({ id: session.id }) },
    )
    expect(res.status).toBe(200)
    const row = await prisma.testimonialSessionInvite.findFirst({ where: { sessionId: session.id, userId: friend.id } })
    expect(row).not.toBeNull()
  })
})
