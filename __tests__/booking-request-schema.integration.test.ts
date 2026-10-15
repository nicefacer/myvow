/**
 * @jest-environment node
 */

/**
 * Slice 20b schema: BookingRequest persists with PENDING default, and the
 * database CHECK constraint rejects endAt <= startAt.
 *
 * Run `npm run test:db:reset` first.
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
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0

async function makeUser(role: 'COACH' | 'MEMBER') {
  n += 1
  return prisma.user.create({
    data: { email: `br-${role}-${n}-${run}@example.test`, firstName: 'U', lastName: `${n}`, role },
    select: { id: true },
  })
}

async function makeFixture() {
  const coach = await makeUser('COACH')
  const client = await makeUser('MEMBER')
  const profile = await prisma.coachProfile.create({
    data: {
      userId: coach.id,
      handle: `br-${n}-${run}`,
      displayName: 'Coach',
      title: 'T',
      about: 'a',
    },
    select: { id: true },
  })
  const service = await prisma.coachService.create({
    data: { profileId: profile.id, title: 'Session', durationMinutes: 60 },
    select: { id: true },
  })
  return { coachUserId: coach.id, clientUserId: client.id, serviceId: service.id }
}

describe('booking request schema', () => {
  it('persists a PENDING booking request and rejects endAt <= startAt', async () => {
    const { coachUserId, clientUserId, serviceId } = await makeFixture()
    const start = new Date(Date.now() + 86_400_000)
    const end = new Date(start.getTime() + 60 * 60_000)

    const req = await prisma.bookingRequest.create({
      data: { coachUserId, clientUserId, serviceId, startAt: start, endAt: end, clientTimezone: 'America/New_York' },
    })
    expect(req.status).toBe('PENDING')
    expect(req.appointmentId).toBeNull()

    // inverted and zero-length ranges are both rejected by booking_requests_time_chk
    await expect(
      prisma.bookingRequest.create({
        data: { coachUserId, clientUserId, serviceId, startAt: end, endAt: start, clientTimezone: 'UTC' },
      })
    ).rejects.toThrow()
    await expect(
      prisma.bookingRequest.create({
        data: { coachUserId, clientUserId, serviceId, startAt: start, endAt: start, clientTimezone: 'UTC' },
      })
    ).rejects.toThrow()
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
