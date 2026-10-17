/**
 * @jest-environment node
 */

/**
 * Slice 20a schema: CoachAvailability / CoachTimeOff / CoachAppointment persist
 * and the database CHECK constraints reject inverted ranges.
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
    data: { email: `cs-${role}-${n}-${run}@example.test`, firstName: 'U', lastName: `${n}`, role },
    select: { id: true },
  })
}

const T0 = new Date('2026-11-02T15:00:00Z')
const T1 = new Date('2026-11-02T16:00:00Z')

describe('coach schedule schema', () => {
  it('persists an availability window', async () => {
    const coach = await makeUser('COACH')
    const row = await prisma.coachAvailability.create({
      data: { coachUserId: coach.id, dayOfWeek: 1, startMinutes: 540, endMinutes: 1020, timezone: 'America/Chicago' },
    })
    expect(row).toMatchObject({ dayOfWeek: 1, startMinutes: 540, endMinutes: 1020 })
  })

  it('CHECK rejects availability with endMinutes <= startMinutes', async () => {
    const coach = await makeUser('COACH')
    for (const [s, e] of [
      [600, 600],
      [600, 500],
    ]) {
      await expect(
        prisma.coachAvailability.create({
          data: { coachUserId: coach.id, dayOfWeek: 2, startMinutes: s, endMinutes: e, timezone: 'UTC' },
        })
      ).rejects.toThrow()
    }
  })

  it('CHECK keeps availability minutes within 0..1440', async () => {
    const coach = await makeUser('COACH')
    await expect(
      prisma.coachAvailability.create({
        data: { coachUserId: coach.id, dayOfWeek: 2, startMinutes: -1, endMinutes: 60, timezone: 'UTC' },
      })
    ).rejects.toThrow()
    await expect(
      prisma.coachAvailability.create({
        data: { coachUserId: coach.id, dayOfWeek: 2, startMinutes: 60, endMinutes: 1441, timezone: 'UTC' },
      })
    ).rejects.toThrow()
    await expect(
      prisma.coachAvailability.create({
        data: { coachUserId: coach.id, dayOfWeek: 2, startMinutes: 0, endMinutes: 1440, timezone: 'UTC' },
      })
    ).resolves.toBeTruthy()
  })

  it('persists time off and rejects an inverted range', async () => {
    const coach = await makeUser('COACH')
    const row = await prisma.coachTimeOff.create({
      data: { coachUserId: coach.id, startAt: T0, endAt: T1, reason: 'Conference' },
    })
    expect(row.reason).toBe('Conference')
    await expect(
      prisma.coachTimeOff.create({ data: { coachUserId: coach.id, startAt: T1, endAt: T0 } })
    ).rejects.toThrow()
  })

  it('persists an appointment with a clientUserId and one with a clientLabel', async () => {
    const coach = await makeUser('COACH')
    const client = await makeUser('MEMBER')
    const withClient = await prisma.coachAppointment.create({
      data: {
        coachUserId: coach.id,
        clientUserId: client.id,
        title: 'Intro',
        startAt: T0,
        endAt: T1,
        createdByUserId: coach.id,
      },
    })
    expect(withClient).toMatchObject({ clientUserId: client.id, clientLabel: null, status: 'SCHEDULED' })
    const labelled = await prisma.coachAppointment.create({
      data: {
        coachUserId: coach.id,
        clientLabel: 'Walk-in',
        title: 'Chat',
        startAt: T0,
        endAt: T1,
        createdByUserId: coach.id,
        meetingLink: 'https://example.test/m',
      },
    })
    expect(labelled).toMatchObject({ clientUserId: null, clientLabel: 'Walk-in' })
  })

  it('CHECK rejects an appointment with endAt <= startAt', async () => {
    const coach = await makeUser('COACH')
    for (const end of [T0, new Date(T0.getTime() - 60000)]) {
      await expect(
        prisma.coachAppointment.create({
          data: {
            coachUserId: coach.id,
            clientLabel: 'X',
            title: 'Bad',
            startAt: T0,
            endAt: end,
            createdByUserId: coach.id,
          },
        })
      ).rejects.toThrow()
    }
  })

  it('deleting the client nulls clientUserId but keeps the appointment', async () => {
    const coach = await makeUser('COACH')
    const client = await makeUser('MEMBER')
    const appt = await prisma.coachAppointment.create({
      data: {
        coachUserId: coach.id,
        clientUserId: client.id,
        title: 'T',
        startAt: T0,
        endAt: T1,
        createdByUserId: coach.id,
      },
    })
    await prisma.user.delete({ where: { id: client.id } })
    const after = await prisma.coachAppointment.findUnique({ where: { id: appt.id } })
    expect(after?.clientUserId).toBeNull()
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
