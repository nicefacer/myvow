/**
 * @jest-environment node
 */

/**
 * Task 9: `GET /api/community/my-posts` against a real Postgres. Seeds two
 * posts by the caller (one liked/reposted/commented, one plain) plus one
 * post by another user in the same room, and a soft-deleted post of the
 * caller's own. Proves the route returns exactly the caller's two
 * non-deleted posts, newest first, with correct like/repost/comment counts
 * and roomName, and never surfaces the other user's post or the caller's
 * own soft-deleted one.
 *
 * DATABASE_URL is repointed at myvow_test before anything importing
 * @/lib/prisma is required. Run `npm run test:db:reset` first.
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

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const myPostsRoute = require('@/app/api/community/my-posts/route') as typeof import('@/app/api/community/my-posts/route')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

function actAs(email: string) {
  getServerSession.mockResolvedValue({ user: { email } })
}

async function makeUser(tag: string) {
  const user = await prisma.user.create({
    data: { email: `cmyposts-${tag}-${run}@example.test`, firstName: 'U', lastName: tag, role: 'MEMBER' },
    select: { id: true, email: true },
  })
  return user
}

async function makeRoom(tag: string) {
  const room = await prisma.covenantCommunityRoom.create({
    data: { name: `Room ${tag} ${run}`, description: 'd', slug: `cmyposts-${tag}-${run}` },
    select: { id: true, name: true },
  })
  return room
}

function req(qs = ''): Request {
  return new Request(`http://x/api/community/my-posts${qs}`)
}

beforeAll(async () => {
  const rows = await prisma.$queryRawUnsafe<{ current_database: string }[]>('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) throw new Error(`connected to ${rows[0].current_database}`)
})
afterAll(async () => {
  await prisma.$disconnect()
})

describe('GET /api/community/my-posts', () => {
  it('401s when unauthenticated', async () => {
    getServerSession.mockResolvedValue(null)
    const res = await myPostsRoute.GET(req())
    expect(res.status).toBe(401)
  })

  it("returns exactly the caller's own non-deleted posts with counts, newest first", async () => {
    const author = await makeUser('author')
    const other = await makeUser('other')
    const room = await makeRoom('main')

    const first = await prisma.covenantCommunityPost.create({
      data: { roomId: room.id, userId: author.id, title: 'First post', content: 'hello world', moderationStatus: 'APPROVED' },
    })
    // Ensure a distinct createdAt ordering.
    await new Promise((r) => setTimeout(r, 5))
    const second = await prisma.covenantCommunityPost.create({
      data: {
        roomId: room.id,
        userId: author.id,
        title: 'Second post',
        content: 'x'.repeat(200),
        moderationStatus: 'PENDING',
      },
    })

    // Engagement on the second post: a like, a repost counter bump, and two comments (one soft-deleted).
    await prisma.covenantCommunityPost.update({
      where: { id: second.id },
      data: { likeCount: 3, repostCount: 1 },
    })
    await prisma.covenantCommunityComment.create({
      data: { postId: second.id, userId: other.id, content: 'nice' },
    })
    const deletedComment = await prisma.covenantCommunityComment.create({
      data: { postId: second.id, userId: other.id, content: 'spam', deletedAt: new Date() },
    })
    expect(deletedComment.deletedAt).not.toBeNull()

    // Another user's post in the same room -- must never appear.
    await prisma.covenantCommunityPost.create({
      data: { roomId: room.id, userId: other.id, title: 'Not mine', content: 'nope', moderationStatus: 'APPROVED' },
    })

    // The caller's own soft-deleted post -- must never appear.
    await prisma.covenantCommunityPost.create({
      data: {
        roomId: room.id,
        userId: author.id,
        title: 'Deleted post',
        content: 'gone',
        moderationStatus: 'APPROVED',
        deletedAt: new Date(),
      },
    })

    actAs(author.email)
    const res = await myPostsRoute.GET(req())
    expect(res.status).toBe(200)
    const body = await res.json()

    expect(body.posts).toHaveLength(2)
    expect(body.posts.map((p: { id: string }) => p.id)).toEqual([second.id, first.id])
    expect(body.nextCursor).toBeNull()

    const secondOut = body.posts[0]
    expect(secondOut).toMatchObject({
      id: second.id,
      roomId: room.id,
      roomName: room.name,
      title: 'Second post',
      snippet: 'x'.repeat(140),
      likeCount: 3,
      repostCount: 1,
      commentCount: 1,
      moderationStatus: 'PENDING',
    })

    const firstOut = body.posts[1]
    expect(firstOut).toMatchObject({
      id: first.id,
      roomId: room.id,
      roomName: room.name,
      title: 'First post',
      snippet: 'hello world',
      likeCount: 0,
      repostCount: 0,
      commentCount: 0,
      moderationStatus: 'APPROVED',
    })
  })

  it('paginates with a cursor when there are more than 20 posts', async () => {
    const author = await makeUser('paginate')
    const room = await makeRoom('paginate')

    const created: { id: string }[] = []
    for (let i = 0; i < 22; i += 1) {
      const p = await prisma.covenantCommunityPost.create({
        data: { roomId: room.id, userId: author.id, content: `post ${i}`, moderationStatus: 'APPROVED' },
      })
      created.push(p)
      await new Promise((r) => setTimeout(r, 2))
    }
    // Newest first: reverse of creation order.
    const newestFirst = [...created].reverse()

    actAs(author.email)
    const page1 = await myPostsRoute.GET(req())
    const body1 = await page1.json()
    expect(body1.posts).toHaveLength(20)
    expect(body1.posts.map((p: { id: string }) => p.id)).toEqual(newestFirst.slice(0, 20).map((p) => p.id))
    expect(body1.nextCursor).toBe(newestFirst[19].id)

    const page2 = await myPostsRoute.GET(req(`?cursor=${body1.nextCursor}`))
    const body2 = await page2.json()
    expect(body2.posts).toHaveLength(2)
    expect(body2.posts.map((p: { id: string }) => p.id)).toEqual(newestFirst.slice(20).map((p) => p.id))
    expect(body2.nextCursor).toBeNull()
  })

  it('deterministically paginates when timestamps tie (id tiebreaker)', async () => {
    const author = await makeUser('tied-timestamps')
    const room = await makeRoom('tied-timestamps')
    const sameTimestamp = new Date('2026-01-01T00:00:00.000Z')

    // Create 21 posts all with the same createdAt but distinct ids.
    const created: { id: string }[] = []
    for (let i = 0; i < 21; i += 1) {
      const p = await prisma.covenantCommunityPost.create({
        data: {
          roomId: room.id,
          userId: author.id,
          content: `tied post ${i}`,
          moderationStatus: 'APPROVED',
          createdAt: sameTimestamp,
        },
      })
      created.push(p)
    }

    // Without the id tiebreaker, pagination could skip or duplicate rows.
    // With [{ createdAt: 'desc' }, { id: 'desc' }], the ids are in descending order.
    const expectedOrder = [...created].sort((a, b) => b.id.localeCompare(a.id))

    actAs(author.email)
    const page1 = await myPostsRoute.GET(req())
    const body1 = await page1.json()
    expect(body1.posts).toHaveLength(20)
    const page1Ids = body1.posts.map((p: { id: string }) => p.id)
    expect(page1Ids).toEqual(expectedOrder.slice(0, 20).map((p) => p.id))
    expect(body1.nextCursor).toBe(expectedOrder[19].id)

    const page2 = await myPostsRoute.GET(req(`?cursor=${body1.nextCursor}`))
    const body2 = await page2.json()
    expect(body2.posts).toHaveLength(1)
    const page2Ids = body2.posts.map((p: { id: string }) => p.id)
    expect(page2Ids).toEqual(expectedOrder.slice(20).map((p) => p.id))
    expect(body2.nextCursor).toBeNull()

    // Verify set union: all ids from page1 and page2 should match created set with no duplicates.
    const allPageIds = [...page1Ids, ...page2Ids]
    const allCreatedIds = created.map((p) => p.id).sort((a, b) => b.localeCompare(a))
    expect(allPageIds).toEqual(allCreatedIds)
  })
})
