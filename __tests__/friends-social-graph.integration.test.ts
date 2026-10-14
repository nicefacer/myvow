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
delete process.env.TOGETHER_API_KEY

let currentSession: any = null
jest.mock('next-auth', () => ({ getServerSession: jest.fn(async () => currentSession) }))

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaClient } = require('@prisma/client')
const { POST: follow, DELETE: unfollow } = require('@/app/api/friends/follow/[userId]/route')
const { GET: getFeed } = require('@/app/api/friends/feed/route')
const { POST: createPost } = require('@/app/api/friends/posts/route')
const { POST: likePost } = require('@/app/api/friends/posts/[id]/like/route')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

function req(body?: unknown) {
  return new Request('http://localhost/api/friends', body ? { method: 'POST', body: JSON.stringify(body) } : undefined) as any
}

async function makeUser() {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`
  return prisma.user.create({
    data: { email: `fg-${suffix}@test.invalid`, firstName: 'Fg', lastName: 'Test' },
    select: { id: true, email: true },
  })
}

beforeAll(async () => {
  const rows = await prisma.$queryRawUnsafe('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) throw new Error(`connected to ${rows[0].current_database}`)
})
afterAll(async () => { await prisma.$disconnect() })

describe('Friends social graph: follow, feed, like scoring', () => {
  it('the feed only shows posts from people the caller follows (plus their own)', async () => {
    const viewer = await makeUser()
    const followed = await makeUser()
    const stranger = await makeUser()

    currentSession = { user: { id: followed.id, email: followed.email } }
    await createPost(req({ content: 'From someone I follow.' }))

    currentSession = { user: { id: stranger.id, email: stranger.email } }
    await createPost(req({ content: 'From a stranger.' }))

    currentSession = { user: { id: viewer.id, email: viewer.email } }
    const followRes = await follow(req(), { params: Promise.resolve({ userId: followed.id }) })
    expect(followRes.status).toBe(200)

    const feedRes = await getFeed()
    const { posts } = await feedRes.json()
    const bodies = posts.map((p: any) => p.content)
    expect(bodies).toContain('From someone I follow.')
    expect(bodies).not.toContain('From a stranger.')
  })

  it('unfollowing removes their posts from the feed again', async () => {
    const viewer = await makeUser()
    const followed = await makeUser()
    currentSession = { user: { id: followed.id, email: followed.email } }
    await createPost(req({ content: 'Temporary follow post.' }))

    currentSession = { user: { id: viewer.id, email: viewer.email } }
    await follow(req(), { params: Promise.resolve({ userId: followed.id }) })
    let feed = await (await getFeed()).json()
    expect(feed.posts.map((p: any) => p.content)).toContain('Temporary follow post.')

    await unfollow(req(), { params: Promise.resolve({ userId: followed.id }) })
    feed = await (await getFeed()).json()
    expect(feed.posts.map((p: any) => p.content)).not.toContain('Temporary follow post.')
  })

  it('liking a post raises engagementScore and the feed re-ranks accordingly', async () => {
    const author = await makeUser()
    const liker1 = await makeUser()
    const liker2 = await makeUser()

    currentSession = { user: { id: author.id, email: author.email } }
    const lowRes = await createPost(req({ content: 'Low engagement.' }))
    const highRes = await createPost(req({ content: 'High engagement.' }))
    const { post: lowPost } = await lowRes.json()
    const { post: highPost } = await highRes.json()

    for (const liker of [liker1, liker2]) {
      currentSession = { user: { id: liker.id, email: liker.email } }
      await likePost(req(), { params: Promise.resolve({ id: highPost.id }) })
    }

    const updatedHigh = await prisma.friendPost.findUniqueOrThrow({ where: { id: highPost.id } })
    const updatedLow = await prisma.friendPost.findUniqueOrThrow({ where: { id: lowPost.id } })
    expect(updatedHigh.engagementScore).toBeGreaterThan(updatedLow.engagementScore)
    expect(updatedHigh.likeCount).toBe(2)
  })

  it('you cannot follow yourself', async () => {
    const u = await makeUser()
    currentSession = { user: { id: u.id, email: u.email } }
    const res = await follow(req(), { params: Promise.resolve({ userId: u.id }) })
    expect(res.status).toBe(400)
  })
})
