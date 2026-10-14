/**
 * @jest-environment node
 */

/**
 * Slice 18b task 3: HTTP routes for live testimonial sessions
 * (schedule/list/start/end/invite/token). Real Postgres (myvow_test); the
 * LiveKit JWT is decoded to assert the canPublish grant.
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
const { notify } = require('@/lib/notifications/notify') as { notify: jest.Mock }
const live = require('@/app/api/testimonials/live/route') as typeof import('@/app/api/testimonials/live/route')
const start = require('@/app/api/testimonials/live/[id]/start/route') as typeof import('@/app/api/testimonials/live/[id]/start/route')
const end = require('@/app/api/testimonials/live/[id]/end/route') as typeof import('@/app/api/testimonials/live/[id]/end/route')
const invite = require('@/app/api/testimonials/live/[id]/invite/route') as typeof import('@/app/api/testimonials/live/[id]/invite/route')
const token = require('@/app/api/testimonials/live/[id]/token/route') as typeof import('@/app/api/testimonials/live/[id]/token/route')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

async function makeUser(tag: string) {
  return prisma.user.create({
    data: {
      email: `tlr-${tag}-${run}@example.test`,
      firstName: 'Tlr',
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
async function makeFriends(a: string, b: string) {
  await prisma.follow.create({ data: { followerId: a, followingId: b } })
  await prisma.follow.create({ data: { followerId: b, followingId: a } })
}
function ctx(id: string) {
  return { params: Promise.resolve({ id }) }
}
function jsonReq(url: string, method: string, body?: unknown) {
  return new Request(url, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  }) as never
}
function decodePayload(jwt: string): any {
  const part = jwt.split('.')[1]
  return JSON.parse(Buffer.from(part.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'))
}
async function makeSession(hostId: string, status: 'SCHEDULED' | 'LIVE' | 'ENDED' = 'LIVE') {
  return prisma.testimonialLiveSession.create({ data: { hostUserId: hostId, status: status as never } })
}
async function inviteDirect(sessionId: string, userId: string) {
  await prisma.testimonialSessionInvite.create({ data: { sessionId, userId } })
}
function getToken(id: string) {
  return token.GET(jsonReq(`http://localhost/api/testimonials/live/${id}/token`, 'GET'), ctx(id))
}

const ENV_KEYS = ['LIVEKIT_URL', 'LIVEKIT_API_KEY', 'LIVEKIT_API_SECRET'] as const
const savedEnv: Record<string, string | undefined> = {}
beforeAll(async () => {
  const rows = (await prisma.$queryRawUnsafe('SELECT current_database()')) as { current_database: string }[]
  if (rows[0].current_database !== TEST_DB) throw new Error(`connected to ${rows[0].current_database}`)
  for (const k of ENV_KEYS) savedEnv[k] = process.env[k]
})
beforeEach(() => {
  process.env.LIVEKIT_URL = 'wss://example.livekit.test'
  process.env.LIVEKIT_API_KEY = 'testkey'
  process.env.LIVEKIT_API_SECRET = 'test-secret-test-secret-test-secret-1234'
  notify.mockClear()
  currentSession = null
})
afterAll(async () => {
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k]
    else process.env[k] = savedEnv[k]
  }
  await prisma.$disconnect()
})

describe('POST /api/testimonials/live (schedule)', () => {
  it('401 when signed out', async () => {
    as(null)
    const res = await live.POST(jsonReq('http://localhost/api/testimonials/live', 'POST', { title: 'x' }))
    expect(res.status).toBe(401)
  })

  it('201 and creates a SCHEDULED session for the caller', async () => {
    const host = await makeUser('sched')
    as(host)
    const res = await live.POST(
      jsonReq('http://localhost/api/testimonials/live', 'POST', {
        title: 'My testimony',
        scheduledAt: new Date(Date.now() + 3_600_000).toISOString(),
      }),
    )
    expect(res.status).toBe(201)
    const json = await res.json()
    expect(json.session.hostUserId).toBe(host.id)
    expect(json.session.status).toBe('SCHEDULED')
    expect(json.session.title).toBe('My testimony')
  })

  it('404 when the coachProfileId is not the caller\'s', async () => {
    const host = await makeUser('schedcp-h')
    const other = await makeUser('schedcp-o')
    const profile = await prisma.coachProfile.create({
      data: { userId: other.id, handle: `tlr-${run}`, displayName: 'Coach', title: 'T', about: 'a' },
      select: { id: true },
    })
    as(host)
    const res = await live.POST(
      jsonReq('http://localhost/api/testimonials/live', 'POST', { coachProfileId: profile.id }),
    )
    expect(res.status).toBe(404)
  })

  it('400 on an invalid scheduledAt', async () => {
    const host = await makeUser('schedbad')
    as(host)
    const res = await live.POST(
      jsonReq('http://localhost/api/testimonials/live', 'POST', { scheduledAt: 'not-a-date' }),
    )
    expect(res.status).toBe(400)
  })
})

describe('GET /api/testimonials/live (list)', () => {
  it('401 when signed out', async () => {
    as(null)
    const res = await live.GET()
    expect(res.status).toBe(401)
  })

  it('returns hosted and invited-to sessions, not unrelated ones', async () => {
    const host = await makeUser('list-h')
    const stranger = await makeUser('list-s')
    const hosted = await makeSession(host.id, 'SCHEDULED')
    const invitedTo = await makeSession(stranger.id, 'LIVE')
    const unrelated = await makeSession(stranger.id, 'LIVE')
    await inviteDirect(invitedTo.id, host.id)
    as(host)
    const res = await live.GET()
    expect(res.status).toBe(200)
    const json = await res.json()
    const ids = [...json.hosted, ...json.invited].map((s: { id: string }) => s.id)
    expect(json.hosted.map((s: { id: string }) => s.id)).toEqual([hosted.id])
    expect(json.invited.map((s: { id: string }) => s.id)).toEqual([invitedTo.id])
    expect(ids).not.toContain(unrelated.id)
  })
})

describe('start / end (host only)', () => {
  it('401 when signed out', async () => {
    const host = await makeUser('se-401')
    const s = await makeSession(host.id, 'SCHEDULED')
    as(null)
    const res = await start.POST(jsonReq('http://x/s', 'POST'), ctx(s.id))
    expect(res.status).toBe(401)
  })

  it('host starts (200 LIVE), a second start is 409', async () => {
    const host = await makeUser('se-host')
    const s = await makeSession(host.id, 'SCHEDULED')
    as(host)
    const first = await start.POST(jsonReq('http://x/s', 'POST'), ctx(s.id))
    expect(first.status).toBe(200)
    expect((await first.json()).session.status).toBe('LIVE')
    const second = await start.POST(jsonReq('http://x/s', 'POST'), ctx(s.id))
    expect(second.status).toBe(409)
  })

  it('a non-host gets 404 on start and end and changes nothing', async () => {
    const host = await makeUser('se-h2')
    const other = await makeUser('se-o2')
    const s = await makeSession(host.id, 'SCHEDULED')
    as(other)
    expect((await start.POST(jsonReq('http://x/s', 'POST'), ctx(s.id))).status).toBe(404)
    expect((await end.POST(jsonReq('http://x/e', 'POST'), ctx(s.id))).status).toBe(404)
    const row = await prisma.testimonialLiveSession.findUnique({ where: { id: s.id } })
    expect(row?.status).toBe('SCHEDULED')
  })

  it('host ends a LIVE session (200 ENDED); ending again is 409; unknown id is 404', async () => {
    const host = await makeUser('se-h3')
    const s = await makeSession(host.id, 'LIVE')
    as(host)
    const first = await end.POST(jsonReq('http://x/e', 'POST'), ctx(s.id))
    expect(first.status).toBe(200)
    expect((await first.json()).session.status).toBe('ENDED')
    expect((await end.POST(jsonReq('http://x/e', 'POST'), ctx(s.id))).status).toBe(409)
    expect((await end.POST(jsonReq('http://x/e', 'POST'), ctx('no-such-id'))).status).toBe(404)
  })
})

describe('POST invite', () => {
  it('401 when signed out', async () => {
    const host = await makeUser('inv-401')
    const s = await makeSession(host.id)
    as(null)
    const res = await invite.POST(jsonReq('http://x/i', 'POST', { userId: 'abc' }), ctx(s.id))
    expect(res.status).toBe(401)
  })

  it('always returns { ok: true }, and notifies only a real friend', async () => {
    const host = await makeUser('inv-h')
    const friend = await makeUser('inv-f')
    const nonFriend = await makeUser('inv-n')
    const s = await makeSession(host.id)
    await makeFriends(host.id, friend.id)
    as(host)

    for (const target of [friend.id, nonFriend.id, 'no-such-user']) {
      const res = await invite.POST(jsonReq('http://x/i', 'POST', { userId: target }), ctx(s.id))
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ ok: true })
    }
    expect(notify).toHaveBeenCalledTimes(1)
    expect(notify.mock.calls[0][0].userId).toBe(friend.id)
    const rows = await prisma.testimonialSessionInvite.findMany({ where: { sessionId: s.id } })
    expect(rows.map((r) => r.userId)).toEqual([friend.id])
  })

  it('a non-host inviting still gets { ok: true } and nothing is written', async () => {
    const host = await makeUser('inv-h2')
    const intruder = await makeUser('inv-i2')
    const friend = await makeUser('inv-f2')
    const s = await makeSession(host.id)
    await makeFriends(intruder.id, friend.id)
    as(intruder)
    const res = await invite.POST(jsonReq('http://x/i', 'POST', { userId: friend.id }), ctx(s.id))
    expect(await res.json()).toEqual({ ok: true })
    expect(notify).not.toHaveBeenCalled()
    expect(await prisma.testimonialSessionInvite.count({ where: { sessionId: s.id } })).toBe(0)
  })

  it('a malformed body is still { ok: true } (no oracle)', async () => {
    const host = await makeUser('inv-h3')
    const s = await makeSession(host.id)
    as(host)
    const res = await invite.POST(jsonReq('http://x/i', 'POST', { nope: 1 }), ctx(s.id))
    expect(await res.json()).toEqual({ ok: true })
  })
})

describe('GET token', () => {
  it('401 when signed out', async () => {
    const host = await makeUser('tok-401')
    const s = await makeSession(host.id)
    as(null)
    expect((await getToken(s.id)).status).toBe(401)
  })

  it('host gets { url, token } with canPublish true, public name, room testimonial-<id>', async () => {
    const host = await makeUser('tok-host')
    const s = await makeSession(host.id)
    as(host)
    const res = await getToken(s.id)
    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json.url).toBe('wss://example.livekit.test')
    const p = decodePayload(json.token)
    expect(p.video.canPublish).toBe(true)
    expect(p.video.canSubscribe).toBe(true)
    expect(p.video.room).toBe(`testimonial-${s.id}`)
    expect(p.sub).toBe(host.id)
    expect(p.name).toBe('Pen tok-host')
    expect(JSON.stringify(p)).not.toContain('Legal')
    expect(JSON.stringify(p)).not.toContain(host.email)
  })

  it('an invited watcher gets a token with canPublish false', async () => {
    const host = await makeUser('tok-h2')
    const watcher = await makeUser('tok-w2')
    const s = await makeSession(host.id)
    await inviteDirect(s.id, watcher.id)
    as(watcher)
    const res = await getToken(s.id)
    expect(res.status).toBe(200)
    const p = decodePayload((await res.json()).token)
    expect(p.video.canPublish).toBe(false)
    expect(p.video.canSubscribe).toBe(true)
    expect(p.video.room).toBe(`testimonial-${s.id}`)
  })

  it('an uninvited user gets 404', async () => {
    const host = await makeUser('tok-h3')
    const rando = await makeUser('tok-r3')
    const s = await makeSession(host.id)
    as(rando)
    expect((await getToken(s.id)).status).toBe(404)
  })

  it('an unknown session id gets 404', async () => {
    const u = await makeUser('tok-unknown')
    as(u)
    expect((await getToken('no-such-session')).status).toBe(404)
  })

  it('a session that is not LIVE gets 404, even for the host', async () => {
    const host = await makeUser('tok-h4')
    const watcher = await makeUser('tok-w4')
    for (const status of ['SCHEDULED', 'ENDED'] as const) {
      const s = await makeSession(host.id, status)
      await inviteDirect(s.id, watcher.id)
      as(host)
      expect((await getToken(s.id)).status).toBe(404)
      as(watcher)
      expect((await getToken(s.id)).status).toBe(404)
    }
  })

  it('503 when LiveKit is not configured', async () => {
    const host = await makeUser('tok-h5')
    const s = await makeSession(host.id)
    for (const k of ENV_KEYS) delete process.env[k]
    as(host)
    const res = await getToken(s.id)
    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ error: 'Live video is not configured' })
  })

  it('a since-blocked invitee gets 404 (either block direction); the host is never blocked out', async () => {
    const host = await makeUser('tok-h6')
    const blockedByHost = await makeUser('tok-b6a')
    const blockedHost = await makeUser('tok-b6b')
    const s = await makeSession(host.id)
    await inviteDirect(s.id, blockedByHost.id)
    await inviteDirect(s.id, blockedHost.id)

    as(blockedByHost)
    expect((await getToken(s.id)).status).toBe(200)

    await prisma.block.create({ data: { blockerId: host.id, blockedId: blockedByHost.id } })
    await prisma.block.create({ data: { blockerId: blockedHost.id, blockedId: host.id } })

    as(blockedByHost)
    expect((await getToken(s.id)).status).toBe(404)
    as(blockedHost)
    expect((await getToken(s.id)).status).toBe(404)
    as(host)
    expect((await getToken(s.id)).status).toBe(200)
  })
})
