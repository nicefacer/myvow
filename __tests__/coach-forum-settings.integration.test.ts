/**
 * @jest-environment node
 */

/**
 * Coach My Forum branding + feature-toggle settings against a real Postgres:
 * updateSettings persists the new columns, and the PATCH route validates them
 * (brandColor hex, http(s)-only contactUrl, contactEmail) with session mocked.
 *
 * Run `npm run test:db:reset` first.
 */
export {}

// Derived from the ambient DATABASE_URL, as every other integration suite
// does, rather than hardcoded.
//
// This line used to pin host, port, user and password:
//
//   postgresql://postgres:postgres@localhost:5433/myvow_test
//
// Port 5433 is one developer's local Postgres. Anywhere else -- CI's service
// container on 5432 included -- these suites failed every run with
// "Can't reach database server at localhost:5433", which is not a flake and
// would have kept CI red permanently.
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
jest.mock('@/lib/ai/agents', () => ({
  moderateCommunityContent: jest.fn(async () => ({ status: 'APPROVED' as const, reason: null })),
}))

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const access = require('@/lib/coach-forum/access') as typeof import('@/lib/coach-forum/access')
const forumLib = require('@/lib/coach-forum/forum') as typeof import('@/lib/coach-forum/forum')
const forumRoute = require('@/app/api/coach/forum/route') as typeof import('@/app/api/coach/forum/route')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

async function makeCoach(tag: string) {
  const user = await prisma.user.create({
    data: { email: `fset-coach-${tag}-${run}@example.test`, firstName: 'C', lastName: tag, role: 'COACH' },
    select: { id: true },
  })
  await prisma.coachProfile.create({
    data: { userId: user.id, handle: `fset-${tag}-${run}`, displayName: `Coach ${tag}`, title: 'T', about: 'a' },
  })
  return user.id
}

function patchReq(body: unknown): Request {
  return new Request('http://coach.localhost/api/coach/forum', {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

describe('updateSettings branding + toggles', () => {
  it('defaults, then persists the new fields', async () => {
    const coachId = await makeCoach('persist')
    const f = (await access.ownerForumFor(coachId))!
    const fresh = await prisma.coachForum.findUniqueOrThrow({ where: { id: f.id } })
    expect(fresh.isActive).toBe(true)
    expect(fresh.membersCanPost).toBe(true)
    expect(fresh.allowComments).toBe(true)
    expect(fresh.showMemberCount).toBe(false)
    expect(fresh.slogan).toBeNull()
    expect(fresh.logoMediaId).toBeNull()

    await forumLib.updateSettings(f.id, {
      isActive: false,
      slogan: 'Grow together',
      brandColor: '#aa22cc',
      contactEmail: 'coach@example.test',
      contactUrl: 'https://example.test/me',
      membersCanPost: false,
      allowComments: false,
      showMemberCount: true,
    })
    const after = await prisma.coachForum.findUniqueOrThrow({ where: { id: f.id } })
    expect(after.isActive).toBe(false)
    expect(after.slogan).toBe('Grow together')
    expect(after.brandColor).toBe('#aa22cc')
    expect(after.contactEmail).toBe('coach@example.test')
    expect(after.contactUrl).toBe('https://example.test/me')
    expect(after.membersCanPost).toBe(false)
    expect(after.allowComments).toBe(false)
    expect(after.showMemberCount).toBe(true)
  })
})

describe('PATCH /api/coach/forum validation', () => {
  it('accepts valid branding and persists it', async () => {
    const coachId = await makeCoach('ok')
    getServerSession.mockResolvedValue({ user: { id: coachId } })
    const res = await forumRoute.PATCH(
      patchReq({ brandColor: '#0A1b2C', contactUrl: 'http://example.test', contactEmail: 'a@example.test', slogan: 'Hi', showMemberCount: true })
    )
    expect(res.status).toBe(200)
    const f = (await access.ownerForumFor(coachId))!
    const row = await prisma.coachForum.findUniqueOrThrow({ where: { id: f.id } })
    expect(row.brandColor).toBe('#0A1b2C')
    expect(row.showMemberCount).toBe(true)
  })

  it('rejects a non-hex brandColor', async () => {
    const coachId = await makeCoach('badcolor')
    getServerSession.mockResolvedValue({ user: { id: coachId } })
    const res = await forumRoute.PATCH(patchReq({ brandColor: 'red' }))
    expect(res.status).toBe(400)
  })

  it('rejects a non-http contactUrl', async () => {
    const coachId = await makeCoach('badurl')
    getServerSession.mockResolvedValue({ user: { id: coachId } })
    for (const bad of ['javascript:alert(1)', 'ftp://example.test', 'not a url']) {
      const res = await forumRoute.PATCH(patchReq({ contactUrl: bad }))
      expect(res.status).toBe(400)
    }
  })

  it('rejects a non-email contactEmail', async () => {
    const coachId = await makeCoach('bademail')
    getServerSession.mockResolvedValue({ user: { id: coachId } })
    const res = await forumRoute.PATCH(patchReq({ contactEmail: 'nope' }))
    expect(res.status).toBe(400)
  })
})

describe('GET /api/coach/forum member count', () => {
  it('counts only ACTIVE members (BANNED excluded), leaves posts count alone', async () => {
    const coachId = await makeCoach('count')
    const f = (await access.ownerForumFor(coachId))!
    const mk = async (tag: string) =>
      (
        await prisma.user.create({
          data: { email: `fset-m-${tag}-${run}@example.test`, firstName: 'M', lastName: tag, role: 'MEMBER' },
          select: { id: true },
        })
      ).id
    const [a, b, c] = [await mk('a'), await mk('b'), await mk('c')]
    await prisma.coachForumMember.create({ data: { forumId: f.id, userId: a, status: 'ACTIVE' } })
    await prisma.coachForumMember.create({ data: { forumId: f.id, userId: b, status: 'ACTIVE' } })
    await prisma.coachForumMember.create({ data: { forumId: f.id, userId: c, status: 'BANNED' } })

    getServerSession.mockResolvedValue({ user: { id: coachId } })
    const res = await forumRoute.GET()
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.forum._count.members).toBe(2)
    expect(body.forum._count.posts).toBe(0)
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
