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

let currentSession: any = null
jest.mock('next-auth', () => ({ getServerSession: jest.fn(async () => currentSession) }))
jest.mock('@/lib/notifications/notify', () => ({
  notify: jest.fn(async () => undefined),
  notifyMany: jest.fn(async () => undefined),
}))

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaClient } = require('@prisma/client')
const { notify, notifyMany } = require('@/lib/notifications/notify')
const { seedCircle100Badge, CIRCLE_100_BADGE_SLUG } = require('@/lib/prayer/seed-badge')
const { awardCircleLeaderBadge } = require('@/lib/prayer/rewards')
const { scheduleSession } = require('@/lib/prayer/sessions')
const { POST: joinCircle } = require('@/app/api/prayer-circles/[id]/join/route')
const { POST: scheduleRoute } = require('@/app/api/prayer-circles/[id]/sessions/route')
const { POST: startRoute } = require('@/app/api/prayer-circles/[id]/sessions/[sessionId]/start/route')
const { POST: endRoute } = require('@/app/api/prayer-circles/[id]/sessions/[sessionId]/end/route')
const { GET: tokenRoute } = require('@/app/api/prayer-circles/[id]/sessions/[sessionId]/token/route')
const { POST: inviteRoute } = require('@/app/api/prayer-circles/[id]/invite/route')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

const LK_KEYS = ['LIVEKIT_URL', 'LIVEKIT_API_KEY', 'LIVEKIT_API_SECRET'] as const
const savedEnv: Record<string, string | undefined> = {}

function uniq() {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`
}
function jsonReq(body?: unknown) {
  return new Request('http://localhost/api/prayer-circles', {
    method: 'POST',
    body: body === undefined ? undefined : JSON.stringify(body),
  }) as any
}
const circleParams = (id: string) => ({ params: Promise.resolve({ id }) })
const sessionParams = (id: string, sessionId: string) => ({ params: Promise.resolve({ id, sessionId }) })

async function makeUser(opts: { miracle?: boolean; role?: string; displayName?: string } = {}) {
  const user = await prisma.user.create({
    data: {
      email: `ps-${uniq()}@test.invalid`,
      firstName: 'Ps',
      lastName: 'Test',
      role: opts.role,
      displayName: opts.displayName,
    },
    select: { id: true, email: true },
  })
  if (opts.miracle !== false) {
    await prisma.covenantSubscription.create({ data: { userId: user.id, tier: 'MIRACLE', status: 'ACTIVE' } })
  }
  return user
}
const as = (u: { id: string; email: string } | null) => {
  currentSession = u ? { user: { id: u.id, email: u.email } } : null
}
async function makeCircle(leaderUserId?: string) {
  return prisma.prayerCircle.create({
    data: { name: `Circle ${uniq()}`, description: 'test', isPublished: true, leaderUserId },
  })
}
async function join(circleId: string, u: { id: string; email: string }) {
  as(u)
  return joinCircle(jsonReq(), circleParams(circleId))
}
function setLiveKitEnv() {
  process.env.LIVEKIT_URL = 'wss://live.test.invalid'
  process.env.LIVEKIT_API_KEY = 'devkey'
  process.env.LIVEKIT_API_SECRET = 'a-secret-that-is-long-enough-for-hs256-signing'
}

let badgeId: string

beforeAll(async () => {
  const rows = await prisma.$queryRawUnsafe('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) throw new Error(`connected to ${rows[0].current_database}`)
  badgeId = (await seedCircle100Badge(prisma)).id
  for (const k of LK_KEYS) savedEnv[k] = process.env[k]
})
afterAll(async () => {
  for (const k of LK_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k]
    else process.env[k] = savedEnv[k]
  }
  await prisma.$disconnect()
})
beforeEach(() => {
  notify.mockClear()
  notifyMany.mockClear()
  currentSession = null
})

describe('session lifecycle', () => {
  it('schedule is leader-only (non-leader and stranger get 404)', async () => {
    const leader = await makeUser()
    const other = await makeUser()
    const circle = await makeCircle(leader.id)
    const when = new Date(Date.now() + 86_400_000).toISOString()

    as(other)
    const denied = await scheduleRoute(jsonReq({ scheduledAt: when }), circleParams(circle.id))
    expect(denied.status).toBe(404)
    expect(await prisma.prayerCircleSession.count({ where: { circleId: circle.id } })).toBe(0)

    as(leader)
    const ok = await scheduleRoute(jsonReq({ scheduledAt: when }), circleParams(circle.id))
    expect(ok.status).toBe(201)
    const { session } = await ok.json()
    expect(session.status).toBe('SCHEDULED')

    const bad = await scheduleRoute(jsonReq({ scheduledAt: 'not-a-date' }), circleParams(circle.id))
    expect(bad.status).toBe(400)

    // null / epoch / past / wrong-typed scheduledAt are all rejected
    for (const v of [null, 0, '1970-01-01T00:00:00Z', new Date(Date.now() - 86_400_000).toISOString(), true, '']) {
      const r = await scheduleRoute(jsonReq({ scheduledAt: v }), circleParams(circle.id))
      expect(r.status).toBe(400)
    }
    expect((await scheduleRoute(jsonReq({}), circleParams(circle.id))).status).toBe(400)
    expect(await prisma.prayerCircleSession.count({ where: { circleId: circle.id } })).toBe(1)

    as(null)
    const anon = await scheduleRoute(jsonReq({ scheduledAt: when }), circleParams(circle.id))
    expect(anon.status).toBe(401)
  })

  it('scheduleSession persists recordRequested (default false), via the lib and the route', async () => {
    const leader = await makeUser()
    const other = await makeUser()
    const circle = await makeCircle(leader.id)
    const when = new Date(Date.now() + 86_400_000)

    const plain = await scheduleSession(circle.id, leader.id, when)
    expect(plain.ok).toBe(true)
    expect(plain.session.recordRequested).toBe(false)
    expect(plain.session.egressId).toBeNull()
    expect(plain.session.recordingMediaId).toBeNull()
    expect(plain.session.recordedAt).toBeNull()

    const rec = await scheduleSession(circle.id, leader.id, when, { recordRequested: true })
    expect(rec.ok).toBe(true)
    expect(rec.session.recordRequested).toBe(true)
    const row = await prisma.prayerCircleSession.findUnique({ where: { id: rec.session.id } })
    expect(row.recordRequested).toBe(true)

    // the leader gate is unchanged: a non-leader gets not_found and nothing is created
    const denied = await scheduleSession(circle.id, other.id, when, { recordRequested: true })
    expect(denied).toEqual({ ok: false, reason: 'not_found' })

    // route: recordRequested true is persisted; omitted is false; non-boolean is a 400
    as(leader)
    const viaRoute = await scheduleRoute(jsonReq({ scheduledAt: when.toISOString(), recordRequested: true }), circleParams(circle.id))
    expect(viaRoute.status).toBe(201)
    expect((await viaRoute.json()).session.recordRequested).toBe(true)
    const viaRouteDefault = await scheduleRoute(jsonReq({ scheduledAt: when.toISOString() }), circleParams(circle.id))
    expect((await viaRouteDefault.json()).session.recordRequested).toBe(false)
    const badType = await scheduleRoute(jsonReq({ scheduledAt: when.toISOString(), recordRequested: 'yes' }), circleParams(circle.id))
    expect(badType.status).toBe(400)
  })

  it('start -> LIVE and end -> ENDED, leader only, scoped to the circle', async () => {
    const leader = await makeUser()
    const other = await makeUser()
    const circle = await makeCircle(leader.id)
    const otherCircle = await makeCircle(other.id)
    const s = await prisma.prayerCircleSession.create({ data: { circleId: circle.id, scheduledAt: new Date() } })

    as(other)
    expect((await startRoute(jsonReq(), sessionParams(circle.id, s.id))).status).toBe(404)
    // other leads a different circle: the session id under the wrong circle is 404 too
    expect((await startRoute(jsonReq(), sessionParams(otherCircle.id, s.id))).status).toBe(404)

    as(leader)
    const started = await startRoute(jsonReq(), sessionParams(circle.id, s.id))
    expect(started.status).toBe(200)
    expect((await started.json()).session.status).toBe('LIVE')
    const live = await prisma.prayerCircleSession.findUnique({ where: { id: s.id } })
    expect(live.status).toBe('LIVE')
    expect(live.startedAt).toBeTruthy()

    // starting again is a state conflict
    expect((await startRoute(jsonReq(), sessionParams(circle.id, s.id))).status).toBe(409)

    as(other)
    expect((await endRoute(jsonReq(), sessionParams(circle.id, s.id))).status).toBe(404)

    as(leader)
    const ended = await endRoute(jsonReq(), sessionParams(circle.id, s.id))
    expect(ended.status).toBe(200)
    const done = await prisma.prayerCircleSession.findUnique({ where: { id: s.id } })
    expect(done.status).toBe('ENDED')
    expect(done.endedAt).toBeTruthy()
  })
})

describe('GET token', () => {
  async function liveSetup() {
    const leader = await makeUser()
    const member = await makeUser({ displayName: 'Prayer Pal' })
    const outsider = await makeUser()
    const circle = await makeCircle(leader.id)
    await prisma.prayerCircleMembership.create({ data: { circleId: circle.id, userId: member.id } })
    const live = await prisma.prayerCircleSession.create({
      data: { circleId: circle.id, scheduledAt: new Date(), status: 'LIVE', startedAt: new Date() },
    })
    const scheduled = await prisma.prayerCircleSession.create({
      data: { circleId: circle.id, scheduledAt: new Date() },
    })
    return { member, outsider, circle, live, scheduled }
  }

  it('returns {url, token} for a member of a LIVE session', async () => {
    setLiveKitEnv()
    const { member, circle, live } = await liveSetup()
    as(member)
    const res = await tokenRoute(jsonReq(), sessionParams(circle.id, live.id))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.url).toBe('wss://live.test.invalid')
    expect(typeof body.token).toBe('string')
    const payload = JSON.parse(Buffer.from(body.token.split('.')[1], 'base64url').toString())
    expect(payload.sub).toBe(member.id)
    expect(payload.name).toBe('Prayer Pal')
    expect(payload.video.room).toBe(`prayer-${live.id}`)
  })

  it('the circle leader with NO membership row can get a token for their own LIVE session', async () => {
    setLiveKitEnv()
    const leader = await makeUser()
    const circle = await makeCircle(leader.id)
    expect(await prisma.prayerCircleMembership.count({ where: { circleId: circle.id, userId: leader.id } })).toBe(0)
    const live = await prisma.prayerCircleSession.create({
      data: { circleId: circle.id, scheduledAt: new Date(), status: 'LIVE', startedAt: new Date() },
    })
    as(leader)
    const res = await tokenRoute(jsonReq(), sessionParams(circle.id, live.id))
    expect(res.status).toBe(200)
    const body = await res.json()
    const payload = JSON.parse(Buffer.from(body.token.split('.')[1], 'base64url').toString())
    expect(payload.sub).toBe(leader.id)
    expect(payload.video.room).toBe(`prayer-${live.id}`)

    // the leader of a DIFFERENT circle is still a stranger here
    const otherLeader = await makeUser()
    await makeCircle(otherLeader.id)
    as(otherLeader)
    expect((await tokenRoute(jsonReq(), sessionParams(circle.id, live.id))).status).toBe(404)
  })

  it('404 for a non-member and for a session that is not LIVE', async () => {
    setLiveKitEnv()
    const { member, outsider, circle, live, scheduled } = await liveSetup()
    as(outsider)
    expect((await tokenRoute(jsonReq(), sessionParams(circle.id, live.id))).status).toBe(404)
    as(member)
    expect((await tokenRoute(jsonReq(), sessionParams(circle.id, scheduled.id))).status).toBe(404)
    // a LIVE session id under a different circle id is also 404
    const stranger = await makeCircle()
    expect((await tokenRoute(jsonReq(), sessionParams(stranger.id, live.id))).status).toBe(404)
  })

  it('503 when LiveKit is not configured', async () => {
    for (const k of LK_KEYS) delete process.env[k]
    const { member, circle, live } = await liveSetup()
    as(member)
    const res = await tokenRoute(jsonReq(), sessionParams(circle.id, live.id))
    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ error: 'Live video is not configured' })
  })
})

describe('join cap and 100 Circle badge', () => {
  async function fillCircle(circleId: string, count: number) {
    const stamp = uniq()
    await prisma.user.createMany({
      data: Array.from({ length: count }, (_, i) => ({
        email: `fill-${stamp}-${i}@test.invalid`,
        firstName: 'Fill',
        lastName: 'Member',
      })),
    })
    const users = await prisma.user.findMany({
      where: { email: { startsWith: `fill-${stamp}-` } },
      select: { id: true },
    })
    await prisma.prayerCircleMembership.createMany({
      data: users.map((u: { id: string }) => ({ circleId, userId: u.id })),
    })
  }

  it('the 100th join succeeds, awards the leader once, notifies admins; the 101st gets 409', async () => {
    const admin = await makeUser({ role: 'ADMIN', miracle: false })
    const leader = await makeUser()
    const circle = await makeCircle(leader.id)
    await fillCircle(circle.id, 98)

    const j99 = await makeUser()
    const j100 = await makeUser()
    const j101 = await makeUser()

    expect((await join(circle.id, j99)).status).toBe(200)
    expect(await prisma.userBadge.count({ where: { userId: leader.id, badgeId } })).toBe(0)
    expect(notifyMany).not.toHaveBeenCalled()

    expect((await join(circle.id, j100)).status).toBe(200)
    expect(await prisma.prayerCircleMembership.count({ where: { circleId: circle.id } })).toBe(100)
    expect(await prisma.userBadge.count({ where: { userId: leader.id, badgeId } })).toBe(1)
    expect(notifyMany).toHaveBeenCalledTimes(1)
    const [ids, payload] = notifyMany.mock.calls[0]
    expect(ids).toContain(admin.id)
    expect(payload.category).toBe('announcements')
    expect(payload.title).toBe('100 Circle reached')

    // the 101st is refused and is not added
    const full = await join(circle.id, j101)
    expect(full.status).toBe(409)
    expect(await full.json()).toEqual({ error: 'This prayer circle is full (100 members)' })
    expect(await prisma.prayerCircleMembership.count({ where: { circleId: circle.id } })).toBe(100)

    // an existing member re-joining a full circle is idempotent, not a 409, and not a second award
    expect((await join(circle.id, j100)).status).toBe(200)

    // second award attempt: no duplicate badge, no second admin notification
    await awardCircleLeaderBadge(circle.id)
    expect(await prisma.userBadge.count({ where: { userId: leader.id, badgeId } })).toBe(1)
    expect(notifyMany).toHaveBeenCalledTimes(1)
    expect(CIRCLE_100_BADGE_SLUG).toBe('circle-100')
  })

  it('a notifier failure on the 100th join never fails the join (reward is best-effort)', async () => {
    const leader = await makeUser()
    const circle = await makeCircle(leader.id)
    await fillCircle(circle.id, 99)
    const j100 = await makeUser()

    notifyMany.mockRejectedValueOnce(new Error('notifier down'))
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    try {
      const res = await join(circle.id, j100)
      expect(res.status).toBe(200)
      expect(notifyMany).toHaveBeenCalledTimes(1) // the real catch path ran
      expect(warn).toHaveBeenCalled()
    } finally {
      warn.mockRestore()
    }
    expect(await prisma.prayerCircleMembership.count({ where: { circleId: circle.id } })).toBe(100)
    expect(await prisma.prayerCircleMembership.count({ where: { circleId: circle.id, userId: j100.id } })).toBe(1)
  })

  it('awardCircleLeaderBadge is a no-op below 100 members or with no leader, and never throws', async () => {
    const leader = await makeUser()
    const small = await makeCircle(leader.id)
    await fillCircle(small.id, 5)
    await awardCircleLeaderBadge(small.id)
    expect(await prisma.userBadge.count({ where: { userId: leader.id, badgeId } })).toBe(0)

    const leaderless = await makeCircle()
    await fillCircle(leaderless.id, 100)
    await awardCircleLeaderBadge(leaderless.id)
    await expect(awardCircleLeaderBadge('no-such-circle')).resolves.toBeUndefined()
    expect(notifyMany).not.toHaveBeenCalled()
  })
})

describe('POST invite', () => {
  it('a member invites a user: the target is notified; non-members get 404', async () => {
    const leader = await makeUser()
    const member = await makeUser()
    const outsider = await makeUser()
    const target = await makeUser({ miracle: false })
    const circle = await makeCircle(leader.id)
    await prisma.prayerCircleMembership.create({ data: { circleId: circle.id, userId: member.id } })

    as(outsider)
    expect((await inviteRoute(jsonReq({ userId: target.id }), circleParams(circle.id))).status).toBe(404)
    expect(notify).not.toHaveBeenCalled()

    as(member)
    const res = await inviteRoute(jsonReq({ userId: target.id }), circleParams(circle.id))
    expect(res.status).toBe(200)
    expect(notify).toHaveBeenCalledTimes(1)
    const arg = notify.mock.calls[0][0]
    expect(arg.userId).toBe(target.id)
    expect(arg.category).toBe('group')
    expect(arg.link).toContain('prayer-circles')

    // unknown targets look the same (no oracle) and send nothing
    notify.mockClear()
    const unknown = await inviteRoute(jsonReq({ userId: 'no-such-user' }), circleParams(circle.id))
    expect(unknown.status).toBe(200)
    expect(notify).not.toHaveBeenCalled()

    const bad = await inviteRoute(jsonReq({}), circleParams(circle.id))
    expect(bad.status).toBe(400)
  })
})
