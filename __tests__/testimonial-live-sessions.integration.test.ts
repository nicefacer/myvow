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

jest.mock('@/lib/notifications/notify', () => ({
  notify: jest.fn(async () => undefined),
  notifyMany: jest.fn(async () => undefined),
}))

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaClient } = require('@prisma/client')
const { notify } = require('@/lib/notifications/notify')
const {
  scheduleSession,
  startSession,
  endSession,
  inviteFriend,
  canWatch,
} = require('@/lib/testimonials/live-sessions')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

function uniq() {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`
}
async function makeUser() {
  return prisma.user.create({
    data: { email: `tls-${uniq()}@test.invalid`, firstName: 'Tls', lastName: 'Test' },
    select: { id: true },
  })
}
async function makeCoachProfile(userId: string) {
  return prisma.coachProfile.create({
    data: { userId, handle: `tls-${uniq()}`, displayName: 'Coach', title: 'T', about: 'a' },
    select: { id: true },
  })
}
async function follow(followerId: string, followingId: string) {
  await prisma.follow.create({ data: { followerId, followingId } })
}
async function makeFriends(a: string, b: string) {
  await follow(a, b)
  await follow(b, a)
}

beforeAll(async () => {
  const rows = await prisma.$queryRawUnsafe('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) throw new Error(`connected to ${rows[0].current_database}`)
})
afterAll(async () => {
  await prisma.$disconnect()
})
beforeEach(() => {
  notify.mockClear()
})

describe('scheduleSession', () => {
  it('rejects a coachProfileId the host does not own', async () => {
    const host = await makeUser()
    const other = await makeUser()
    const profile = await makeCoachProfile(other.id)
    const res = await scheduleSession(host.id, { coachProfileId: profile.id })
    expect(res).toEqual({ ok: false, reason: 'not_found' })
    expect(await prisma.testimonialLiveSession.count({ where: { hostUserId: host.id } })).toBe(0)
  })

  it('creates a SCHEDULED session when the host owns the coach profile', async () => {
    const host = await makeUser()
    const profile = await makeCoachProfile(host.id)
    const when = new Date(Date.now() + 86_400_000)
    const res = await scheduleSession(host.id, { coachProfileId: profile.id, title: 'My story', scheduledAt: when })
    expect(res.ok).toBe(true)
    expect(res.session.status).toBe('SCHEDULED')
    expect(res.session.hostUserId).toBe(host.id)
    expect(res.session.coachProfileId).toBe(profile.id)
    expect(res.session.title).toBe('My story')
    expect(res.session.scheduledAt.getTime()).toBe(when.getTime())
  })

  it('creates a platform session when coachProfileId is null or omitted', async () => {
    const host = await makeUser()
    const a = await scheduleSession(host.id, { coachProfileId: null })
    expect(a.ok).toBe(true)
    expect(a.session.coachProfileId).toBeNull()
    const b = await scheduleSession(host.id, {})
    expect(b.ok).toBe(true)
    expect(b.session.status).toBe('SCHEDULED')
  })

  it('persists recordRequested when asked, and defaults it to false', async () => {
    const host = await makeUser()
    const rec = await scheduleSession(host.id, { recordRequested: true })
    expect(rec.ok).toBe(true)
    expect(rec.session.recordRequested).toBe(true)
    const row = await prisma.testimonialLiveSession.findUniqueOrThrow({ where: { id: rec.session.id } })
    expect(row.recordRequested).toBe(true)
    expect(row.egressId).toBeNull()
    expect(row.recordingMediaId).toBeNull()
    const plain = await scheduleSession(host.id, {})
    expect(plain.session.recordRequested).toBe(false)
  })
})

describe('startSession / endSession', () => {
  it('start moves SCHEDULED -> LIVE, host only', async () => {
    const host = await makeUser()
    const stranger = await makeUser()
    const { session } = await scheduleSession(host.id, {})

    expect(await startSession(session.id, stranger.id)).toEqual({ ok: false, reason: 'not_found' })
    expect(await startSession('no-such-session', host.id)).toEqual({ ok: false, reason: 'not_found' })
    expect((await prisma.testimonialLiveSession.findUnique({ where: { id: session.id } })).status).toBe('SCHEDULED')

    const res = await startSession(session.id, host.id)
    expect(res.ok).toBe(true)
    expect(res.session.status).toBe('LIVE')
    expect(res.session.startedAt).toBeTruthy()

    // starting again is a state conflict
    expect(await startSession(session.id, host.id)).toEqual({ ok: false, reason: 'bad_state' })
  })

  it('two concurrent starts: exactly one ok, one bad_state', async () => {
    const host = await makeUser()
    const { session } = await scheduleSession(host.id, {})
    const settled = await Promise.allSettled([startSession(session.id, host.id), startSession(session.id, host.id)])
    const values = settled.map((s) => {
      expect(s.status).toBe('fulfilled')
      return (s as PromiseFulfilledResult<any>).value
    })
    expect(values.filter((v) => v.ok).length).toBe(1)
    const failed = values.filter((v) => !v.ok)
    expect(failed.length).toBe(1)
    expect(failed[0].reason).toBe('bad_state')
  })

  it('end moves LIVE -> ENDED, host only, and only from LIVE', async () => {
    const host = await makeUser()
    const stranger = await makeUser()
    const { session } = await scheduleSession(host.id, {})

    // not live yet
    expect(await endSession(session.id, host.id)).toEqual({ ok: false, reason: 'bad_state' })
    await startSession(session.id, host.id)

    expect(await endSession(session.id, stranger.id)).toEqual({ ok: false, reason: 'not_found' })
    expect((await prisma.testimonialLiveSession.findUnique({ where: { id: session.id } })).status).toBe('LIVE')

    const res = await endSession(session.id, host.id)
    expect(res.ok).toBe(true)
    expect(res.session.status).toBe('ENDED')
    expect(res.session.endedAt).toBeTruthy()
    expect(await endSession(session.id, host.id)).toEqual({ ok: false, reason: 'bad_state' })
  })
})

describe('inviteFriend', () => {
  it('a mutual, unblocked friend is invited: row created and notified', async () => {
    const host = await makeUser()
    const friend = await makeUser()
    await makeFriends(host.id, friend.id)
    const { session } = await scheduleSession(host.id, {})

    expect(await inviteFriend(session.id, host.id, friend.id)).toEqual({ ok: true })
    expect(await prisma.testimonialSessionInvite.count({ where: { sessionId: session.id, userId: friend.id } })).toBe(1)
    expect(notify).toHaveBeenCalledTimes(1)
    const arg = notify.mock.calls[0][0]
    expect(arg.userId).toBe(friend.id)
    expect(arg.category).toBe('group')
    expect(arg.link).toBe('/client/dashboard/testimonials')

    // idempotent: re-inviting does not duplicate the row
    expect(await inviteFriend(session.id, host.id, friend.id)).toEqual({ ok: true })
    expect(await prisma.testimonialSessionInvite.count({ where: { sessionId: session.id, userId: friend.id } })).toBe(1)
  })

  it('re-inviting the same friend does not notify a second time', async () => {
    const host = await makeUser()
    const friend = await makeUser()
    await makeFriends(host.id, friend.id)
    const { session } = await scheduleSession(host.id, {})
    expect(await inviteFriend(session.id, host.id, friend.id)).toEqual({ ok: true })
    expect(notify).toHaveBeenCalledTimes(1)
    expect(await inviteFriend(session.id, host.id, friend.id)).toEqual({ ok: true })
    expect(notify).toHaveBeenCalledTimes(1)
    expect(await prisma.testimonialSessionInvite.count({ where: { sessionId: session.id, userId: friend.id } })).toBe(1)
  })

  it('an inactive or deleted mutual friend is rejected: no row, no notify', async () => {
    const host = await makeUser()
    const inactive = await makeUser()
    const deleted = await makeUser()
    await makeFriends(host.id, inactive.id)
    await makeFriends(host.id, deleted.id)
    await prisma.user.update({ where: { id: inactive.id }, data: { isActive: false } })
    await prisma.user.update({ where: { id: deleted.id }, data: { deletedAt: new Date() } })
    const { session } = await scheduleSession(host.id, {})
    expect(await inviteFriend(session.id, host.id, inactive.id)).toEqual({ ok: false })
    expect(await inviteFriend(session.id, host.id, deleted.id)).toEqual({ ok: false })
    expect(await prisma.testimonialSessionInvite.count({ where: { sessionId: session.id } })).toBe(0)
    expect(notify).not.toHaveBeenCalled()
  })

  it('a notifier failure never fails the invite', async () => {
    const host = await makeUser()
    const friend = await makeUser()
    await makeFriends(host.id, friend.id)
    const { session } = await scheduleSession(host.id, {})
    notify.mockRejectedValueOnce(new Error('notifier down'))
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    try {
      expect(await inviteFriend(session.id, host.id, friend.id)).toEqual({ ok: true })
      expect(warn).toHaveBeenCalled()
    } finally {
      warn.mockRestore()
    }
    expect(await prisma.testimonialSessionInvite.count({ where: { sessionId: session.id } })).toBe(1)
  })

  it('a one-way follow (either direction) is not a friendship: no row, no notify', async () => {
    const host = await makeUser()
    const hostFollowsOnly = await makeUser()
    const followsHostOnly = await makeUser()
    await follow(host.id, hostFollowsOnly.id)
    await follow(followsHostOnly.id, host.id)
    const { session } = await scheduleSession(host.id, {})

    expect(await inviteFriend(session.id, host.id, hostFollowsOnly.id)).toEqual({ ok: false })
    expect(await inviteFriend(session.id, host.id, followsHostOnly.id)).toEqual({ ok: false })
    expect(await prisma.testimonialSessionInvite.count({ where: { sessionId: session.id } })).toBe(0)
    expect(notify).not.toHaveBeenCalled()
  })

  it('a blocked pair (either direction) is refused', async () => {
    const host = await makeUser()
    const blockedByHost = await makeUser()
    const blocksHost = await makeUser()
    await makeFriends(host.id, blockedByHost.id)
    await makeFriends(host.id, blocksHost.id)
    await prisma.block.create({ data: { blockerId: host.id, blockedId: blockedByHost.id } })
    await prisma.block.create({ data: { blockerId: blocksHost.id, blockedId: host.id } })
    const { session } = await scheduleSession(host.id, {})

    expect(await inviteFriend(session.id, host.id, blockedByHost.id)).toEqual({ ok: false })
    expect(await inviteFriend(session.id, host.id, blocksHost.id)).toEqual({ ok: false })
    expect(await prisma.testimonialSessionInvite.count({ where: { sessionId: session.id } })).toBe(0)
    expect(notify).not.toHaveBeenCalled()
  })

  it('self-invite and non-host callers are refused', async () => {
    const host = await makeUser()
    const friend = await makeUser()
    const stranger = await makeUser()
    await makeFriends(host.id, friend.id)
    await makeFriends(stranger.id, friend.id)
    const { session } = await scheduleSession(host.id, {})

    expect(await inviteFriend(session.id, host.id, host.id)).toEqual({ ok: false })
    // a non-host cannot invite even their own friend to someone else's session
    expect(await inviteFriend(session.id, stranger.id, friend.id)).toEqual({ ok: false })
    expect(await inviteFriend('no-such-session', host.id, friend.id)).toEqual({ ok: false })
    expect(await prisma.testimonialSessionInvite.count({ where: { sessionId: session.id } })).toBe(0)
    expect(notify).not.toHaveBeenCalled()
  })
})

describe('canWatch', () => {
  it('true for the host and an invitee, false for a stranger', async () => {
    const host = await makeUser()
    const friend = await makeUser()
    const stranger = await makeUser()
    await makeFriends(host.id, friend.id)
    const { session } = await scheduleSession(host.id, {})
    await inviteFriend(session.id, host.id, friend.id)

    expect(await canWatch(session.id, host.id)).toBe(true)
    expect(await canWatch(session.id, friend.id)).toBe(true)
    expect(await canWatch(session.id, stranger.id)).toBe(false)
    expect(await canWatch('no-such-session', host.id)).toBe(false)
  })
})
