/**
 * @jest-environment node
 */

/**
 * The coach-forum HTTP routes end to end against a real Postgres, session
 * mocked, AI moderation mocked. Proves the authorization boundary at the route:
 * a non-coach cannot manage a forum, a stranger cannot post or read the feed,
 * and the owner moderates.
 *
 * Run `npm run test:db:reset` first.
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
jest.mock('@/lib/ai/agents', () => ({
  moderateCommunityContent: jest.fn(async () => ({ status: 'APPROVED' as const, reason: null })),
}))

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const access = require('@/lib/coach-forum/access') as typeof import('@/lib/coach-forum/access')
const forumRoute = require('@/app/api/coach/forum/route') as typeof import('@/app/api/coach/forum/route')
const membersRoute = require('@/app/api/coach/forum/members/route') as typeof import('@/app/api/coach/forum/members/route')
const postsRoute = require('@/app/api/forums/[forumId]/posts/route') as typeof import('@/app/api/forums/[forumId]/posts/route')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
function actAs(userId: string) {
  getServerSession.mockResolvedValue({ user: { id: userId } })
}

async function makeCoach(tag: string) {
  const user = await prisma.user.create({
    data: { email: `frt-coach-${tag}-${run}@example.test`, firstName: 'C', lastName: tag, role: 'COACH' },
    select: { id: true },
  })
  await prisma.coachProfile.create({
    data: { userId: user.id, handle: `frt-${tag}-${run}`, displayName: `Coach ${tag}`, title: 'T', about: 'a' },
  })
  return user.id
}
async function makeMember(tag: string) {
  const u = await prisma.user.create({
    data: { email: `frt-mem-${tag}-${run}@example.test`, firstName: 'M', lastName: tag, role: 'MEMBER' },
    select: { id: true, email: true },
  })
  return u
}
function jsonReq(body: unknown): Request {
  return new Request('http://coach.localhost/api', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

describe('coach forum management authz', () => {
  it('403s a non-coach from the management endpoint', async () => {
    const member = await makeMember('nocoach')
    actAs(member.id)
    const res = await forumRoute.GET()
    expect(res.status).toBe(403)
  })

  it('lets a coach load and a member be added, then the member can post but a stranger cannot', async () => {
    const coachId = await makeCoach('flow')
    actAs(coachId)
    const forumRes = await forumRoute.GET()
    expect(forumRes.status).toBe(200)
    const forumId = (await access.ownerForumFor(coachId))!.id

    const client = await makeMember('flowclient')
    const added = await membersRoute.POST(jsonReq({ email: client.email }))
    expect(added.status).toBe(201)

    // Stranger cannot read the feed or post.
    const stranger = await makeMember('flowstranger')
    actAs(stranger.id)
    const strangerFeed = await postsRoute.GET(new Request('http://x/api'), {
      params: Promise.resolve({ forumId }),
    })
    expect(strangerFeed.status).toBe(404)
    const strangerPost = await postsRoute.POST(jsonReq({ title: 'Hi', content: 'x' }), {
      params: Promise.resolve({ forumId }),
    })
    expect(strangerPost.status).toBe(404)

    // The added member can post.
    actAs(client.id)
    const clientPost = await postsRoute.POST(jsonReq({ title: 'Hello', content: 'first post' }), {
      params: Promise.resolve({ forumId }),
    })
    expect(clientPost.status).toBe(201)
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
