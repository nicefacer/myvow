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
// moderateCommunityContent degrades to APPROVED without a key -- deterministic.
delete process.env.TOGETHER_API_KEY

let currentSession: any = null
jest.mock('next-auth', () => ({ getServerSession: jest.fn(async () => currentSession) }))
jest.mock('next/cache', () => ({ revalidatePath: jest.fn() }))

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaClient } = require('@prisma/client')
const {
  createCovenantCommunityPost,
  toggleCommunityPostLike,
  repostCommunityPost,
} = require('@/app/actions/covenant-community')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

async function makeUser() {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`
  const user = await prisma.user.create({
    data: { email: `village-${suffix}@test.invalid`, firstName: 'Vil', lastName: 'Test' },
    select: { id: true, email: true },
  })
  return user
}

async function makeRoom() {
  return prisma.covenantCommunityRoom.create({
    data: { name: `Room ${Date.now()}`, description: 'test room' },
  })
}

beforeAll(async () => {
  const rows = await prisma.$queryRawUnsafe('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) throw new Error(`connected to ${rows[0].current_database}`)
})
afterAll(async () => { await prisma.$disconnect() })

describe('The Village: posting, liking, reposting, engagement ranking', () => {
  it('a post with no model key lands APPROVED immediately', async () => {
    const u = await makeUser()
    const room = await makeRoom()
    currentSession = { user: { id: u.id, email: u.email } }

    await createCovenantCommunityPost({ roomId: room.id, content: 'Praying for everyone today.', isAnonymous: false })

    const post = await prisma.covenantCommunityPost.findFirst({ where: { roomId: room.id } })
    expect(post?.moderationStatus).toBe('APPROVED')
    expect(post?.engagementScore).toBe(0)
  })

  it('liking a post raises its likeCount and engagementScore; unliking reverses it', async () => {
    const author = await makeUser()
    const liker = await makeUser()
    const room = await makeRoom()
    currentSession = { user: { id: author.id, email: author.email } }
    await createCovenantCommunityPost({ roomId: room.id, content: 'A post to like.', isAnonymous: false })
    const post = await prisma.covenantCommunityPost.findFirstOrThrow({ where: { roomId: room.id } })

    currentSession = { user: { id: liker.id, email: liker.email } }
    const liked = await toggleCommunityPostLike(post.id)
    expect(liked.liked).toBe(true)

    let updated = await prisma.covenantCommunityPost.findUniqueOrThrow({ where: { id: post.id } })
    expect(updated.likeCount).toBe(1)
    expect(updated.engagementScore).toBeGreaterThan(0)

    const unliked = await toggleCommunityPostLike(post.id)
    expect(unliked.liked).toBe(false)
    updated = await prisma.covenantCommunityPost.findUniqueOrThrow({ where: { id: post.id } })
    expect(updated.likeCount).toBe(0)
    expect(updated.engagementScore).toBe(0)
  })

  it('a repost creates a new post pointing at the original and increments repostCount', async () => {
    const author = await makeUser()
    const reposter = await makeUser()
    const room = await makeRoom()
    currentSession = { user: { id: author.id, email: author.email } }
    await createCovenantCommunityPost({ roomId: room.id, content: 'Original content.', isAnonymous: false })
    const original = await prisma.covenantCommunityPost.findFirstOrThrow({ where: { roomId: room.id } })

    currentSession = { user: { id: reposter.id, email: reposter.email } }
    await repostCommunityPost(original.id, 'Sharing this.')

    const repost = await prisma.covenantCommunityPost.findFirstOrThrow({ where: { repostOfId: original.id } })
    expect(repost.content).toBe('Sharing this.')
    expect(repost.userId).toBe(reposter.id)

    const updatedOriginal = await prisma.covenantCommunityPost.findUniqueOrThrow({ where: { id: original.id } })
    expect(updatedOriginal.repostCount).toBe(1)
    expect(updatedOriginal.engagementScore).toBe(5) // repostCount(1) * 5
  })

  it('more-liked posts rank first (engagement ordering)', async () => {
    const author = await makeUser()
    const room = await makeRoom()
    currentSession = { user: { id: author.id, email: author.email } }
    await createCovenantCommunityPost({ roomId: room.id, content: 'Low engagement post.', isAnonymous: false })
    await createCovenantCommunityPost({ roomId: room.id, content: 'High engagement post.', isAnonymous: false })

    const [low, high] = await prisma.covenantCommunityPost.findMany({
      where: { roomId: room.id },
      orderBy: { createdAt: 'asc' },
    })

    const likers = await Promise.all([makeUser(), makeUser(), makeUser()])
    for (const liker of likers) {
      currentSession = { user: { id: liker.id, email: liker.email } }
      await toggleCommunityPostLike(high.id)
    }

    const ranked = await prisma.covenantCommunityPost.findMany({
      where: { roomId: room.id },
      orderBy: [{ engagementScore: 'desc' }, { createdAt: 'desc' }],
    })
    expect(ranked[0].id).toBe(high.id)
    expect(ranked[1].id).toBe(low.id)
  })
})
