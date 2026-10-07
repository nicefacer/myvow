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

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaClient } = require('@prisma/client')
const { GET: listCircles } = require('@/app/api/prayer-circles/route')
const { POST: joinCircle } = require('@/app/api/prayer-circles/[id]/join/route')
const { GET: getCircle } = require('@/app/api/prayer-circles/[id]/route')
const { POST: postToCircle } = require('@/app/api/prayer-circles/[id]/posts/route')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

function req(body?: unknown) {
  return new Request('http://localhost/api/prayer-circles', body ? { method: 'POST', body: JSON.stringify(body) } : undefined) as any
}

async function makeUser(tier?: 'STANDER' | 'MIRACLE') {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`
  const user = await prisma.user.create({
    data: { email: `pc-${suffix}@test.invalid`, firstName: 'Pc', lastName: 'Test' },
    select: { id: true, email: true },
  })
  if (tier) {
    await prisma.covenantSubscription.create({ data: { userId: user.id, tier, status: 'ACTIVE' } })
  }
  return user
}

async function makeCircle() {
  return prisma.prayerCircle.create({
    data: { name: `Circle ${Date.now()}`, description: 'test circle', isPublished: true },
  })
}

beforeAll(async () => {
  const rows = await prisma.$queryRawUnsafe('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) throw new Error(`connected to ${rows[0].current_database}`)
})
afterAll(async () => { await prisma.$disconnect() })

describe('Prayer Circles: Miracle-only gating', () => {
  it('a FREE user is refused the directory with a 402-style upgrade gate', async () => {
    const u = await makeUser()
    currentSession = { user: { id: u.id, email: u.email } }
    const res = await listCircles()
    expect(res.status).toBe(402)
    const body = await res.json()
    expect(body.requiredPlan).toBe('MIRACLE')
  })

  it('a STANDER user is also refused', async () => {
    const u = await makeUser('STANDER')
    currentSession = { user: { id: u.id, email: u.email } }
    const res = await listCircles()
    expect(res.status).toBe(402)
  })

  it('a MIRACLE user can list, join, and post to a circle', async () => {
    const u = await makeUser('MIRACLE')
    const circle = await makeCircle()
    currentSession = { user: { id: u.id, email: u.email } }

    const listRes = await listCircles()
    expect(listRes.status).toBe(200)

    const joinRes = await joinCircle(req(), { params: Promise.resolve({ id: circle.id }) })
    expect(joinRes.status).toBe(200)

    const postRes = await postToCircle(req({ content: 'Please pray for my marriage.' }), {
      params: Promise.resolve({ id: circle.id }),
    })
    expect(postRes.status).toBe(201)
  })

  it('a MIRACLE user who has not joined cannot read the circle feed', async () => {
    const u = await makeUser('MIRACLE')
    const circle = await makeCircle()
    currentSession = { user: { id: u.id, email: u.email } }

    const res = await getCircle(req(), { params: Promise.resolve({ id: circle.id }) })
    expect(res.status).toBe(403)
  })
})

describe('Prayer Circles: detail carries the live-session UI fields', () => {
  it('returns memberCount, cap, isLeader and recent/open sessions; a leader without a membership can read it', async () => {
    const leader = await makeUser('MIRACLE')
    const circle = await prisma.prayerCircle.create({
      data: { name: `Led ${Date.now()}`, description: 'd', isPublished: true, leaderUserId: leader.id },
    })
    const day = 24 * 60 * 60 * 1000
    await prisma.prayerCircleSession.create({ data: { circleId: circle.id, scheduledAt: new Date(Date.now() + day) } })
    await prisma.prayerCircleSession.create({
      data: { circleId: circle.id, scheduledAt: new Date(Date.now() - 60 * day), status: 'ENDED' },
    })
    currentSession = { user: { id: leader.id, email: leader.email } }

    const listBody = await (await listCircles()).json()
    expect(listBody.circles.find((c: any) => c.id === circle.id).isMember).toBe(true)

    const res = await getCircle(req(), { params: Promise.resolve({ id: circle.id }) })
    expect(res.status).toBe(200)
    const { circle: detail } = await res.json()
    expect(detail.isLeader).toBe(true)
    expect(detail.memberCap).toBe(100)
    expect(detail.memberCount).toBe(0)
    expect(detail.sessions).toHaveLength(1)
    expect(detail.sessions[0].status).toBe('SCHEDULED')
  })
})
