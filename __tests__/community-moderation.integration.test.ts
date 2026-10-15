/**
 * @jest-environment node
 */

/**
 * Task 7: the moderation queue that escalates AI-flagged posts to the room's
 * assigned manager. moderateCommunityContent() (Slice 4) already sets
 * moderationStatus at create time; this proves the query that routes
 * PENDING/REJECTED items to the right human against a real Postgres --
 * a room's manager sees only their rooms' items, ADMIN/SUPER_ADMIN see all,
 * and anyone else sees none.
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

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const moderation = require('@/lib/community/moderation') as typeof import('@/lib/community/moderation')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

async function makeUser(tag: string, role: 'STAFF' | 'ADMIN' | 'MEMBER') {
  return prisma.user.create({
    data: { email: `mod-${tag}-${run}@example.test`, firstName: 'U', lastName: tag, role },
    select: { id: true, role: true },
  })
}

describe('pendingForModerator', () => {
  it("scopes to the manager's rooms; admins see all rooms; anyone else sees none", async () => {
    const mgrA = await makeUser('mgra', 'STAFF')
    const mgrB = await makeUser('mgrb', 'STAFF')
    const admin = await makeUser('admin', 'ADMIN')
    const stranger = await makeUser('stranger', 'MEMBER')
    const author = await makeUser('author', 'MEMBER')

    const roomA = await prisma.covenantCommunityRoom.create({
      data: { name: `Room A ${run}`, description: 'd', managerId: mgrA.id },
    })
    const roomB = await prisma.covenantCommunityRoom.create({
      data: { name: `Room B ${run}`, description: 'd', managerId: mgrB.id },
    })

    const postA = await prisma.covenantCommunityPost.create({
      data: { roomId: roomA.id, userId: author.id, content: 'flagged a', moderationStatus: 'PENDING' },
    })
    const postB = await prisma.covenantCommunityPost.create({
      data: { roomId: roomB.id, userId: author.id, content: 'flagged b', moderationStatus: 'REJECTED' },
    })
    // Noise that must never surface: an approved post, and a soft-deleted
    // pending post, both in room A.
    const approvedPost = await prisma.covenantCommunityPost.create({
      data: { roomId: roomA.id, userId: author.id, content: 'fine', moderationStatus: 'APPROVED' },
    })
    const deletedPost = await prisma.covenantCommunityPost.create({
      data: {
        roomId: roomA.id,
        userId: author.id,
        content: 'deleted',
        moderationStatus: 'PENDING',
        deletedAt: new Date(),
      },
    })

    const forMgrA = await moderation.pendingForModerator({ id: mgrA.id, role: mgrA.role })
    expect(forMgrA.posts.map((p) => p.id)).toEqual([postA.id])
    expect(forMgrA.posts[0].room).toMatchObject({ id: roomA.id, name: roomA.name, managerId: mgrA.id })
    expect(forMgrA.comments).toEqual([])

    const forMgrB = await moderation.pendingForModerator({ id: mgrB.id, role: mgrB.role })
    expect(forMgrB.posts.map((p) => p.id)).toEqual([postB.id])

    // An admin sees every room, so this is about THIS suite's rows, not about
    // what else is in the database. The integration suites share myvow_test
    // and deliberately do not clean up (append-only audit tables cannot be
    // torn down), so another suite's pending post is a legitimate row in an
    // admin-wide query -- and an exact-equality assertion here failed roughly
    // one run in two, depending on which suites ran first.
    //
    // Containment still carries the claim: the admin sees posts from BOTH
    // rooms, which neither manager does. The two negative assertions keep what
    // exact equality used to cover for free -- that an approved post and a
    // soft-deleted one never surface, not even for an admin.
    const forAdmin = await moderation.pendingForModerator({ id: admin.id, role: admin.role })
    const adminPostIds = forAdmin.posts.map((p) => p.id)
    expect(adminPostIds).toEqual(expect.arrayContaining([postA.id, postB.id]))
    expect(adminPostIds).not.toContain(approvedPost.id)
    expect(adminPostIds).not.toContain(deletedPost.id)

    const forStranger = await moderation.pendingForModerator({ id: stranger.id, role: stranger.role })
    expect(forStranger.posts).toEqual([])
    expect(forStranger.comments).toEqual([])
  })

  it('orders oldest first', async () => {
    const mgr = await makeUser('mgrorder', 'STAFF')
    const author = await makeUser('authororder', 'MEMBER')
    const room = await prisma.covenantCommunityRoom.create({
      data: { name: `Room Order ${run}`, description: 'd', managerId: mgr.id },
    })
    const first = await prisma.covenantCommunityPost.create({
      data: { roomId: room.id, userId: author.id, content: 'first', moderationStatus: 'PENDING' },
    })
    const second = await prisma.covenantCommunityPost.create({
      data: { roomId: room.id, userId: author.id, content: 'second', moderationStatus: 'PENDING' },
    })
    const items = await moderation.pendingForModerator({ id: mgr.id, role: mgr.role })
    expect(items.posts.map((p) => p.id)).toEqual([first.id, second.id])
  })

  it('surfaces PENDING/REJECTED comments scoped to the manager rooms; admins see all; non-managers see none', async () => {
    const mgrA = await makeUser('cmgra', 'STAFF')
    const mgrB = await makeUser('cmgrb', 'STAFF')
    const admin = await makeUser('cadmin', 'ADMIN')
    const stranger = await makeUser('cstranger', 'MEMBER')
    const author = await makeUser('cauthor', 'MEMBER')

    const roomA = await prisma.covenantCommunityRoom.create({
      data: { name: `Comment Room A ${run}`, description: 'd', managerId: mgrA.id },
    })
    const roomB = await prisma.covenantCommunityRoom.create({
      data: { name: `Comment Room B ${run}`, description: 'd', managerId: mgrB.id },
    })

    const postA = await prisma.covenantCommunityPost.create({
      data: { roomId: roomA.id, userId: author.id, content: 'post in room a', moderationStatus: 'APPROVED' },
    })
    const postB = await prisma.covenantCommunityPost.create({
      data: { roomId: roomB.id, userId: author.id, content: 'post in room b', moderationStatus: 'APPROVED' },
    })

    const commentA = await prisma.covenantCommunityComment.create({
      data: { postId: postA.id, userId: author.id, content: 'flagged comment a', moderationStatus: 'PENDING' },
    })
    const commentB = await prisma.covenantCommunityComment.create({
      data: { postId: postB.id, userId: author.id, content: 'flagged comment b', moderationStatus: 'REJECTED' },
    })
    // Noise that must never surface: an approved comment, and a soft-deleted
    // pending comment, both on post A.
    const approvedComment = await prisma.covenantCommunityComment.create({
      data: { postId: postA.id, userId: author.id, content: 'fine comment', moderationStatus: 'APPROVED' },
    })
    const deletedComment = await prisma.covenantCommunityComment.create({
      data: {
        postId: postA.id,
        userId: author.id,
        content: 'deleted comment',
        moderationStatus: 'PENDING',
        deletedAt: new Date(),
      },
    })

    const forMgrA = await moderation.pendingForModerator({ id: mgrA.id, role: mgrA.role })
    expect(forMgrA.comments.map((c) => c.id)).toEqual([commentA.id])
    expect(forMgrA.comments[0].post).toMatchObject({ id: postA.id, room: { id: roomA.id, name: roomA.name } })

    const forMgrB = await moderation.pendingForModerator({ id: mgrB.id, role: mgrB.role })
    expect(forMgrB.comments.map((c) => c.id)).toEqual([commentB.id])

    // Containment, and the two negatives, for the reason given on the posts
    // assertion above: an admin-wide query legitimately sees other suites' rows.
    const forAdmin = await moderation.pendingForModerator({ id: admin.id, role: admin.role })
    const adminCommentIds = forAdmin.comments.map((c) => c.id)
    expect(adminCommentIds).toEqual(expect.arrayContaining([commentA.id, commentB.id]))
    expect(adminCommentIds).not.toContain(approvedComment.id)
    expect(adminCommentIds).not.toContain(deletedComment.id)

    const forStranger = await moderation.pendingForModerator({ id: stranger.id, role: stranger.role })
    expect(forStranger.comments).toEqual([])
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
