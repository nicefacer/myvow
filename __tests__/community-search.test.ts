/**
 * @jest-environment node
 */

/**
 * Task 8: community search + autocomplete against a real Postgres. Seeds a
 * room with a title-match post and a body-only-match post, plus a
 * soft-deleted post and a non-approved post that must never surface, and
 * proves the title match ranks first. Also covers the multi-room `roomIds`
 * scope used when no single room is in play.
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
const search = require('@/lib/community/search') as typeof import('@/lib/community/search')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

async function makeUser(tag: string) {
  const user = await prisma.user.create({
    data: { email: `csearch-${tag}-${run}@example.test`, firstName: 'U', lastName: tag, role: 'MEMBER' },
    select: { id: true },
  })
  return user.id
}

async function makeRoom(tag: string) {
  const room = await prisma.covenantCommunityRoom.create({
    data: { name: `Room ${tag}`, description: 'd', slug: `csearch-${tag}-${run}` },
    select: { id: true },
  })
  return room.id
}

describe('searchCommunityPosts (single room)', () => {
  it('ranks title matches first and excludes soft-deleted, non-approved, and other-room posts', async () => {
    const userId = await makeUser('one')
    const roomId = await makeRoom('one')
    const otherRoomId = await makeRoom('other')

    const titleMatch = await prisma.covenantCommunityPost.create({
      data: {
        roomId,
        userId,
        title: 'Rebuilding trust after conflict',
        content: 'a post about healing',
        moderationStatus: 'APPROVED',
      },
    })
    const bodyMatch = await prisma.covenantCommunityPost.create({
      data: {
        roomId,
        userId,
        title: 'Weekly check-in',
        content: 'trust exercise inside',
        moderationStatus: 'APPROVED',
      },
    })
    // Soft-deleted: matches the query but must never surface.
    await prisma.covenantCommunityPost.create({
      data: {
        roomId,
        userId,
        title: 'Trust deleted post',
        content: 'trust',
        moderationStatus: 'APPROVED',
        deletedAt: new Date(),
      },
    })
    // Not approved: must never surface.
    await prisma.covenantCommunityPost.create({
      data: { roomId, userId, title: 'Trust pending post', content: 'trust', moderationStatus: 'PENDING' },
    })
    // Different room: must not surface when scoped by roomId.
    await prisma.covenantCommunityPost.create({
      data: {
        roomId: otherRoomId,
        userId,
        title: 'Trust in another room',
        content: 'trust',
        moderationStatus: 'APPROVED',
      },
    })

    const results = await search.searchCommunityPosts('trust', { roomId })
    expect(results.length).toBe(2)
    expect(results.map((r) => r.id).sort()).toEqual([titleMatch.id, bodyMatch.id].sort())
    // The title match ranks above the body-only match.
    expect(results[0].id).toBe(titleMatch.id)
    expect(results[0].title).toBe('Rebuilding trust after conflict')

    const auto = await search.autocompleteCommunityPosts('reb', { roomId })
    expect(auto.length).toBe(1)
    expect(auto[0].title).toBe('Rebuilding trust after conflict')
  })
})

describe('searchCommunityPosts (roomIds scope)', () => {
  it('bounds results to the caller-visible room ids, not a single room', async () => {
    const userId = await makeUser('two')
    const roomA = await makeRoom('two-a')
    const roomB = await makeRoom('two-b')
    const roomC = await makeRoom('two-c')

    const inA = await prisma.covenantCommunityPost.create({
      data: { roomId: roomA, userId, title: 'Faithful trust A', content: 'x', moderationStatus: 'APPROVED' },
    })
    const inB = await prisma.covenantCommunityPost.create({
      data: { roomId: roomB, userId, title: 'Faithful trust B', content: 'x', moderationStatus: 'APPROVED' },
    })
    await prisma.covenantCommunityPost.create({
      data: { roomId: roomC, userId, title: 'Faithful trust C', content: 'x', moderationStatus: 'APPROVED' },
    })

    const results = await search.searchCommunityPosts('faithful trust', { roomIds: [roomA, roomB] })
    expect(results.map((r) => r.id).sort()).toEqual([inA.id, inB.id].sort())
  })
})
