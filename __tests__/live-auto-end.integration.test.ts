/** @jest-environment node */
process.env.DATABASE_URL = 'postgresql://postgres:postgres@localhost:5433/myvow_test'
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
