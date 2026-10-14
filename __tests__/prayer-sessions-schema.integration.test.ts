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

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaClient } = require('@prisma/client')
const { seedCircle100Badge, CIRCLE_100_BADGE_SLUG } = require('@/lib/prayer/seed-badge')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

beforeAll(async () => {
  const rows = await prisma.$queryRawUnsafe('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) throw new Error(`connected to ${rows[0].current_database}`)
})
afterAll(async () => {
  await prisma.$disconnect()
})

async function makeCircle() {
  return prisma.prayerCircle.create({
    data: { name: `Sess Circle ${Date.now()}-${Math.random()}`, description: 'x', isPublished: true },
  })
}

describe('PrayerCircleSession schema', () => {
  it('defaults to SCHEDULED and transitions to LIVE then ENDED', async () => {
    const circle = await makeCircle()
    const s = await prisma.prayerCircleSession.create({
      data: { circleId: circle.id, scheduledAt: new Date(Date.now() + 3600_000) },
    })
    expect(s.status).toBe('SCHEDULED')
    expect(s.startedAt).toBeNull()
    expect(s.endedAt).toBeNull()

    const live = await prisma.prayerCircleSession.update({
      where: { id: s.id },
      data: { status: 'LIVE', startedAt: new Date() },
    })
    expect(live.status).toBe('LIVE')
    expect(live.startedAt).toBeInstanceOf(Date)

    const ended = await prisma.prayerCircleSession.update({
      where: { id: s.id },
      data: { status: 'ENDED', endedAt: new Date() },
    })
    expect(ended.status).toBe('ENDED')
    expect(ended.endedAt).toBeInstanceOf(Date)
  })

  it('cascades when the circle is deleted', async () => {
    const circle = await makeCircle()
    const s = await prisma.prayerCircleSession.create({
      data: { circleId: circle.id, scheduledAt: new Date() },
    })
    await prisma.prayerCircle.delete({ where: { id: circle.id } })
    expect(await prisma.prayerCircleSession.findUnique({ where: { id: s.id } })).toBeNull()
  })
})

describe('circle-100 badge seed', () => {
  it('creates the badge and is idempotent', async () => {
    await seedCircle100Badge(prisma)
    await seedCircle100Badge(prisma)
    expect(CIRCLE_100_BADGE_SLUG).toBe('circle-100')
    const rows = await prisma.badge.findMany({ where: { slug: 'circle-100' } })
    expect(rows).toHaveLength(1)
    expect(rows[0].name).toBe('100 Circle')
  })
})
