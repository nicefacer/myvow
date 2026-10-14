/**
 * @jest-environment node
 */

/**
 * Slice 20b: open-slot generation (availability minus time-off / booked /
 * pending) against Postgres. Run `npm run test:db:reset` first.
 * Fixed calendar dates + an injected `now` keep this deterministic.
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
const { openSlots, SlotError } = require('@/lib/coach/slots') as typeof import('@/lib/coach/slots')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0

const NOW = new Date('2026-10-07T00:00:00Z')
// Monday 2026-12-07 (EST, UTC-5): 09:00 local = 14:00Z, 10:00 local = 15:00Z.
const MON_FROM = new Date('2026-12-06T00:00:00Z')
const MON_TO = new Date('2026-12-09T00:00:00Z')
const M0900 = '2026-12-07T14:00:00.000Z'
const M1000 = '2026-12-07T15:00:00.000Z'

const iso = (slots: { startAt: Date }[]) => slots.map((s) => s.startAt.toISOString())

async function makeCoach(opts: { published?: boolean; duration?: number | null } = {}) {
  n += 1
  const user = await prisma.user.create({
    data: { email: `sl-coach-${n}-${run}@example.test`, firstName: 'Co', lastName: `${n}`, role: 'COACH' },
    select: { id: true },
  })
  const profile = await prisma.coachProfile.create({
    data: {
      userId: user.id,
      handle: `sl-${n}-${run}`,
      displayName: `Coach ${n}`,
      title: 'T',
      about: 'a',
      isPublished: opts.published ?? true,
    },
    select: { id: true },
  })
  const duration = opts.duration === undefined ? 60 : opts.duration
  const service = await prisma.coachService.create({
    data: { profileId: profile.id, title: 'Session', durationMinutes: duration },
    select: { id: true },
  })
  return { userId: user.id, profileId: profile.id, serviceId: service.id }
}

async function makeClient() {
  n += 1
  return prisma.user.create({
    data: { email: `sl-client-${n}-${run}@example.test`, firstName: 'Cl', lastName: `${n}`, role: 'MEMBER' },
    select: { id: true },
  })
}

async function availability(coachUserId: string, dayOfWeek: number, startMinutes: number, endMinutes: number, timezone: string) {
  await prisma.coachAvailability.create({ data: { coachUserId, dayOfWeek, startMinutes, endMinutes, timezone } })
}

describe('openSlots', () => {
  afterAll(async () => {
    await prisma.$disconnect()
  })

  it('expands a Monday 09:00-11:00 New York window into two 60-minute slots', async () => {
    const c = await makeCoach()
    await availability(c.userId, 1, 9 * 60, 11 * 60, 'America/New_York')
    const slots = await openSlots(c.userId, c.serviceId, MON_FROM, MON_TO, NOW)
    expect(iso(slots)).toEqual([M0900, M1000])
    expect(slots[0].endAt.toISOString()).toBe(M1000)
    expect(slots[1].endAt.toISOString()).toBe('2026-12-07T16:00:00.000Z')
  })

  it('only emits slots that fit fully inside the window', async () => {
    const c = await makeCoach({ duration: 45 })
    await availability(c.userId, 1, 9 * 60, 11 * 60, 'America/New_York')
    const slots = await openSlots(c.userId, c.serviceId, MON_FROM, MON_TO, NOW)
    // 09:00, 09:45 fit; 10:30-11:15 does not.
    expect(iso(slots)).toEqual(['2026-12-07T14:00:00.000Z', '2026-12-07T14:45:00.000Z'])
  })

  it('defaults to 60 minutes when the service has no duration', async () => {
    const c = await makeCoach({ duration: null })
    await availability(c.userId, 1, 9 * 60, 10 * 60, 'America/New_York')
    const slots = await openSlots(c.userId, c.serviceId, MON_FROM, MON_TO, NOW)
    expect(iso(slots)).toEqual([M0900])
  })

  it('is DST-correct: 09:00 local is 14:00Z before the March change and 13:00Z after', async () => {
    const c = await makeCoach()
    await availability(c.userId, 1, 9 * 60, 10 * 60, 'America/New_York')
    const slots = await openSlots(
      c.userId,
      c.serviceId,
      new Date('2027-03-07T00:00:00Z'),
      new Date('2027-03-17T00:00:00Z'),
      NOW,
    )
    // Mon 2027-03-08 is EST (UTC-5); Mon 2027-03-15 is EDT (UTC-4).
    expect(iso(slots)).toEqual(['2027-03-08T14:00:00.000Z', '2027-03-15T13:00:00.000Z'])
  })

  it('removes a slot covered by CoachTimeOff', async () => {
    const c = await makeCoach()
    await availability(c.userId, 1, 9 * 60, 11 * 60, 'America/New_York')
    await prisma.coachTimeOff.create({
      data: { coachUserId: c.userId, startAt: new Date(M0900), endAt: new Date(M1000) },
    })
    const slots = await openSlots(c.userId, c.serviceId, MON_FROM, MON_TO, NOW)
    expect(iso(slots)).toEqual([M1000])
  })

  it('removes a slot overlapping a SCHEDULED appointment but not a CANCELLED one', async () => {
    const c = await makeCoach()
    await availability(c.userId, 1, 9 * 60, 11 * 60, 'America/New_York')
    await prisma.coachAppointment.create({
      data: {
        coachUserId: c.userId,
        title: 'Busy',
        startAt: new Date(M1000),
        endAt: new Date('2026-12-07T16:00:00Z'),
        status: 'SCHEDULED',
        createdByUserId: c.userId,
      },
    })
    await prisma.coachAppointment.create({
      data: {
        coachUserId: c.userId,
        title: 'Cancelled',
        startAt: new Date(M0900),
        endAt: new Date(M1000),
        status: 'CANCELLED',
        createdByUserId: c.userId,
      },
    })
    const slots = await openSlots(c.userId, c.serviceId, MON_FROM, MON_TO, NOW)
    expect(iso(slots)).toEqual([M0900])
  })

  it('removes a slot held by a PENDING booking request; DECLINED and WITHDRAWN do not hold it', async () => {
    const c = await makeCoach()
    const client = await makeClient()
    await availability(c.userId, 1, 9 * 60, 11 * 60, 'America/New_York')
    const mk = (status: 'PENDING' | 'DECLINED' | 'WITHDRAWN', start: string, end: string) =>
      prisma.bookingRequest.create({
        data: {
          coachUserId: c.userId,
          clientUserId: client.id,
          serviceId: c.serviceId,
          startAt: new Date(start),
          endAt: new Date(end),
          clientTimezone: 'America/New_York',
          status,
        },
      })
    await mk('PENDING', M0900, M1000)
    await mk('DECLINED', M1000, '2026-12-07T16:00:00Z')
    expect(iso(await openSlots(c.userId, c.serviceId, MON_FROM, MON_TO, NOW))).toEqual([M1000])

    const w = await makeCoach()
    await availability(w.userId, 1, 9 * 60, 10 * 60, 'America/New_York')
    await prisma.bookingRequest.create({
      data: {
        coachUserId: w.userId,
        clientUserId: client.id,
        serviceId: w.serviceId,
        startAt: new Date(M0900),
        endAt: new Date(M1000),
        clientTimezone: 'America/New_York',
        status: 'WITHDRAWN',
      },
    })
    expect(iso(await openSlots(w.userId, w.serviceId, MON_FROM, MON_TO, NOW))).toEqual([M0900])
  })

  it('treats overlap as half-open: an adjacent appointment does not block a slot', async () => {
    const c = await makeCoach()
    await availability(c.userId, 1, 9 * 60, 10 * 60, 'America/New_York')
    await prisma.coachAppointment.create({
      data: {
        coachUserId: c.userId,
        title: 'Before',
        startAt: new Date('2026-12-07T13:00:00Z'),
        endAt: new Date(M0900),
        status: 'SCHEDULED',
        createdByUserId: c.userId,
      },
    })
    expect(iso(await openSlots(c.userId, c.serviceId, MON_FROM, MON_TO, NOW))).toEqual([M0900])
  })

  it('excludes slots at or before now', async () => {
    const c = await makeCoach()
    await availability(c.userId, 1, 9 * 60, 11 * 60, 'America/New_York')
    // now = exactly the 09:00 slot start: 09:00 is not strictly after, 10:00 is.
    const slots = await openSlots(c.userId, c.serviceId, MON_FROM, MON_TO, new Date(M0900))
    expect(iso(slots)).toEqual([M1000])
    expect(await openSlots(c.userId, c.serviceId, MON_FROM, MON_TO, new Date('2026-12-08T00:00:00Z'))).toEqual([])
  })

  it('defaults now to the real clock (past ranges yield nothing)', async () => {
    const c = await makeCoach()
    await availability(c.userId, 1, 9 * 60, 11 * 60, 'America/New_York')
    expect(
      await openSlots(c.userId, c.serviceId, new Date('2020-01-01T00:00:00Z'), new Date('2020-02-01T00:00:00Z')),
    ).toEqual([])
  })

  it('returns [] for a service the coach does not own', async () => {
    const a = await makeCoach()
    const b = await makeCoach()
    await availability(a.userId, 1, 9 * 60, 11 * 60, 'America/New_York')
    expect(await openSlots(a.userId, b.serviceId, MON_FROM, MON_TO, NOW)).toEqual([])
    expect(await openSlots(a.userId, 'no-such-service', MON_FROM, MON_TO, NOW)).toEqual([])
  })

  it('returns [] when the coach profile is not published', async () => {
    const c = await makeCoach({ published: false })
    await availability(c.userId, 1, 9 * 60, 11 * 60, 'America/New_York')
    expect(await openSlots(c.userId, c.serviceId, MON_FROM, MON_TO, NOW)).toEqual([])
  })

  it('merges multiple windows and returns them sorted by start', async () => {
    const c = await makeCoach()
    await availability(c.userId, 1, 13 * 60, 14 * 60, 'America/New_York')
    await availability(c.userId, 1, 9 * 60, 10 * 60, 'America/New_York')
    const slots = await openSlots(c.userId, c.serviceId, MON_FROM, MON_TO, NOW)
    expect(iso(slots)).toEqual([M0900, '2026-12-07T18:00:00.000Z'])
  })

  it('exports SlotError carrying a status', () => {
    const e = new SlotError(400, 'bad')
    expect(e).toBeInstanceOf(Error)
    expect(e.status).toBe(400)
    expect(e.name).toBe('SlotError')
    expect(e.message).toBe('bad')
  })
})
