/**
 * @jest-environment node
 */

/**
 * Task 8 follow-up: `GET /api/community/search` (global branch, no `roomId`)
 * must exclude rooms the caller is banned from, the same way the
 * room-scoped branch already 404s a banned caller via isBanned(). Proves a
 * banned member's global search never returns the banned room's post, while
 * a non-banned member still finds it, and that a room-scoped search of the
 * banned room 404s as before (unchanged behavior).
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
const searchRoute = require('@/app/api/community/search/route') as typeof import('@/app/api/community/search/route')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

function actAs(email: string) {
  getServerSession.mockResolvedValue({ user: { email } })
}

async function makeUser(tag: string) {
  const user = await prisma.user.create({
    data: { email: `csban-${tag}-${run}@example.test`, firstName: 'U', lastName: tag, role: 'MEMBER' },
    select: { id: true, email: true },
  })
  return user
}

async function makeRoom(tag: string) {
  const room = await prisma.covenantCommunityRoom.create({
    data: { name: `Room ${tag} ${run}`, description: 'd', slug: `csban-${tag}-${run}` },
    select: { id: true, name: true },
  })
  return room
}

function req(qs: string): Request {
  return new Request(`http://x/api/community/search${qs}`)
}

beforeAll(async () => {
  const rows = await prisma.$queryRawUnsafe<{ current_database: string }[]>('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) throw new Error(`connected to ${rows[0].current_database}`)
})
afterAll(async () => {
  await prisma.$disconnect()
})

describe('GET /api/community/search (global scope excludes banned rooms)', () => {
  it('a banned member never sees the banned room in a global search; a non-banned member does', async () => {
    const banned = await makeUser('banned')
    const clean = await makeUser('clean')
    const room = await makeRoom('main')

    const post = await prisma.covenantCommunityPost.create({
      data: {
        roomId: room.id,
        userId: clean.id,
        title: 'Faithful covenant testimony',
        content: 'a story of faithfulness',
        moderationStatus: 'APPROVED',
      },
    })

    await prisma.covenantCommunityRoomBan.create({
      data: { roomId: room.id, userId: banned.id, reason: 'test ban' },
    })

    // Banned member: global search must not return the post from the banned room.
    actAs(banned.email)
    const bannedRes = await searchRoute.GET(req('?q=faithful+covenant'))
    expect(bannedRes.status).toBe(200)
    const bannedBody = await bannedRes.json()
    expect(bannedBody.results.map((r: { id: string }) => r.id)).not.toContain(post.id)
    expect(bannedBody.results).toEqual([])

    // Non-banned member: global search still finds it.
    actAs(clean.email)
    const cleanRes = await searchRoute.GET(req('?q=faithful+covenant'))
    expect(cleanRes.status).toBe(200)
    const cleanBody = await cleanRes.json()
    expect(cleanBody.results.map((r: { id: string }) => r.id)).toContain(post.id)
  })

  it('a room-scoped search of the banned room still 404s (unchanged behavior)', async () => {
    const banned = await makeUser('banned-scoped')
    const clean = await makeUser('clean-scoped')
    const room = await makeRoom('scoped')

    await prisma.covenantCommunityPost.create({
      data: {
        roomId: room.id,
        userId: clean.id,
        title: 'Scoped room testimony',
        content: 'body',
        moderationStatus: 'APPROVED',
      },
    })
    await prisma.covenantCommunityRoomBan.create({
      data: { roomId: room.id, userId: banned.id, reason: 'test ban' },
    })

    actAs(banned.email)
    const res = await searchRoute.GET(req(`?q=scoped&roomId=${room.id}`))
    expect(res.status).toBe(404)
  })
})
