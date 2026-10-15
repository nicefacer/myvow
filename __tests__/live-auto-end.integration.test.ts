/** @jest-environment node */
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
// No LiveKit/object-store env -> isEgressConfigured() is false, so the egress
// stop branch is skipped and no EgressClient is constructed.
import { prisma } from '@/lib/prisma'
import { endAbandonedLiveSessions } from '@/lib/live/auto-end'

const HOUR = 60 * 60 * 1000
const run = Date.now().toString(36)

async function makeHost() {
  return prisma.user.create({
    data: {
      email: `host-${run}-${Math.random().toString(36).slice(2)}@t.test`,
      firstName: 'Host',
      lastName: run,
      displayName: 'Host',
      role: 'MEMBER',
    },
    select: { id: true },
  })
}

describe('endAbandonedLiveSessions', () => {
  it('ends LIVE sessions older than the max duration and leaves recent ones', async () => {
    const now = Date.now()
    const host = await makeHost()

    const staleT = await prisma.testimonialLiveSession.create({
      data: { hostUserId: host.id, status: 'LIVE', startedAt: new Date(now - 7 * HOUR) },
      select: { id: true },
    })
    const freshT = await prisma.testimonialLiveSession.create({
      data: { hostUserId: host.id, status: 'LIVE', startedAt: new Date(now - 1 * HOUR) },
      select: { id: true },
    })
    const scheduledT = await prisma.testimonialLiveSession.create({
      data: { hostUserId: host.id, status: 'SCHEDULED' },
      select: { id: true },
    })

    const circle = await prisma.prayerCircle.create({
      data: { name: `C-${run}`, description: 'd', leaderUserId: host.id },
      select: { id: true },
    })
    const staleP = await prisma.prayerCircleSession.create({
      data: { circleId: circle.id, scheduledAt: new Date(now - 8 * HOUR), status: 'LIVE', startedAt: new Date(now - 8 * HOUR) },
      select: { id: true },
    })
    const freshP = await prisma.prayerCircleSession.create({
      data: { circleId: circle.id, scheduledAt: new Date(now - 1 * HOUR), status: 'LIVE', startedAt: new Date(now - 1 * HOUR) },
      select: { id: true },
    })

    const result = await endAbandonedLiveSessions(now)
    expect(result.testimonial).toBeGreaterThanOrEqual(1)
    expect(result.prayer).toBeGreaterThanOrEqual(1)

    const [st, ft, sc, sp, fp] = await Promise.all([
      prisma.testimonialLiveSession.findUnique({ where: { id: staleT.id }, select: { status: true, endedAt: true } }),
      prisma.testimonialLiveSession.findUnique({ where: { id: freshT.id }, select: { status: true } }),
      prisma.testimonialLiveSession.findUnique({ where: { id: scheduledT.id }, select: { status: true } }),
      prisma.prayerCircleSession.findUnique({ where: { id: staleP.id }, select: { status: true, endedAt: true } }),
      prisma.prayerCircleSession.findUnique({ where: { id: freshP.id }, select: { status: true } }),
    ])

    expect(st?.status).toBe('ENDED')
    expect(st?.endedAt).toBeTruthy()
    expect(ft?.status).toBe('LIVE') // recent -> untouched
    expect(sc?.status).toBe('SCHEDULED') // never started -> untouched
    expect(sp?.status).toBe('ENDED')
    expect(sp?.endedAt).toBeTruthy()
    expect(fp?.status).toBe('LIVE')
  })
})

export {}

// Releases this file's Prisma pool, as the other integration suites do. Suites
// share one worker, so a pool left open here stays open for the rest of the
// run; eighteen such files peaked at 108 connections against Postgres's
// default max_connections of 100, which is why suites failed intermittently
// with "too many clients already" and the failing set moved between runs.
afterAll(async () => {
  await prisma.$disconnect()
})
