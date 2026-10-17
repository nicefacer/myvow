/**
 * @jest-environment node
 */

/**
 * Slice 20b Task 3: client self-booking logic (create / confirm / decline /
 * withdraw) against a real Postgres. Booking serialises with the coach's own
 * schedule writes through the SAME advisory lock, so slot re-verification under
 * the lock is race-safe. Run `npm run test:db:reset` first.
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

const notify = jest.fn().mockResolvedValue(undefined)
jest.mock('@/lib/notifications/notify', () => ({
  notify: (...a: unknown[]) => notify(...a),
  notifyMany: jest.fn(),
}))

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const booking = require('@/lib/coach/booking') as typeof import('@/lib/coach/booking')
/* eslint-enable @typescript-eslint/no-require-imports */

const {
  createBookingRequest,
  confirmBookingRequest,
  declineBookingRequest,
  withdrawBookingRequest,
  listCoachBookingRequests,
  listClientBookingRequests,
  BookingError,
} = booking

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0

// Monday 2026-12-07 (EST, UTC-5): 09:00 local = 14:00Z, 10:00 local = 15:00Z.
const M0900 = new Date('2026-12-07T14:00:00.000Z')
const M1000 = new Date('2026-12-07T15:00:00.000Z')
const M1100 = new Date('2026-12-07T16:00:00.000Z')

async function makeCoach(opts: { published?: boolean; duration?: number | null } = {}) {
  n += 1
  const user = await prisma.user.create({
    data: { email: `bk-coach-${n}-${run}@example.test`, firstName: 'Co', lastName: `${n}`, displayName: `Coach User ${n}`, role: 'COACH' },
    select: { id: true, displayName: true },
  })
  const profile = await prisma.coachProfile.create({
    data: {
      userId: user.id,
      handle: `bk-${n}-${run}`,
      displayName: `Coach ${n}`,
      title: 'T',
      about: 'a',
      isPublished: opts.published ?? true,
    },
    select: { id: true, handle: true },
  })
  const duration = opts.duration === undefined ? 60 : opts.duration
  const service = await prisma.coachService.create({
    data: { profileId: profile.id, title: 'Intro Session', durationMinutes: duration },
    select: { id: true },
  })
  // A standing Monday 09:00-11:00 New York window.
  await prisma.coachAvailability.create({
    data: { coachUserId: user.id, dayOfWeek: 1, startMinutes: 9 * 60, endMinutes: 11 * 60, timezone: 'America/New_York' },
  })
  return { userId: user.id, profileId: profile.id, handle: profile.handle, serviceId: service.id, displayName: user.displayName }
}

async function makeClient(name?: string) {
  n += 1
  return prisma.user.create({
    data: {
      email: `bk-client-${n}-${run}@example.test`,
      firstName: 'Cl',
      lastName: `${n}`,
      displayName: name,
      role: 'MEMBER',
    },
    select: { id: true },
  })
}

beforeEach(() => notify.mockClear())

afterAll(async () => {
  await prisma.$disconnect()
})

describe('createBookingRequest', () => {
  it('creates a PENDING request for a genuinely open slot even though the booker is not yet a client', async () => {
    const c = await makeCoach()
    const client = await makeClient('Pat Booker')
    // The booker is NOT in coachClients -- no escrow/enrolment/session exists.
    const req = await createBookingRequest({ clientUserId: client.id, handle: c.handle, serviceId: c.serviceId, startAt: M0900 })
    expect(req.status).toBe('PENDING')
    expect(req.coachUserId).toBe(c.userId)
    expect(req.clientUserId).toBe(client.id)
    expect(req.startAt.toISOString()).toBe(M0900.toISOString())
    expect(req.endAt.toISOString()).toBe(M1000.toISOString())
    expect(req.clientTimezone).toBe('UTC')
    expect(await prisma.bookingRequest.count({ where: { coachUserId: c.userId, status: 'PENDING' } })).toBe(1)
  })

  it('best-effort notifies the coach of a new request', async () => {
    const c = await makeCoach()
    const client = await makeClient()
    await createBookingRequest({ clientUserId: client.id, handle: c.handle, serviceId: c.serviceId, startAt: M0900 })
    expect(notify).toHaveBeenCalledTimes(1)
    expect(notify.mock.calls[0][0]).toMatchObject({ userId: c.userId, category: 'bookings', severity: 'ACTION' })
  })

  it('still creates the request when notify throws', async () => {
    const c = await makeCoach()
    const client = await makeClient()
    notify.mockRejectedValueOnce(new Error('boom'))
    const req = await createBookingRequest({ clientUserId: client.id, handle: c.handle, serviceId: c.serviceId, startAt: M0900 })
    expect(req.status).toBe('PENDING')
  })

  it('409s a slot already held by a SCHEDULED appointment', async () => {
    const c = await makeCoach()
    const client = await makeClient()
    await prisma.coachAppointment.create({
      data: { coachUserId: c.userId, title: 'Busy', startAt: M0900, endAt: M1000, status: 'SCHEDULED', createdByUserId: c.userId },
    })
    await expect(
      createBookingRequest({ clientUserId: client.id, handle: c.handle, serviceId: c.serviceId, startAt: M0900 })
    ).rejects.toMatchObject({ status: 409 })
    expect(await prisma.bookingRequest.count({ where: { coachUserId: c.userId } })).toBe(0)
  })

  it('409s a slot already held by a PENDING request', async () => {
    const c = await makeCoach()
    const a = await makeClient()
    const b = await makeClient()
    await createBookingRequest({ clientUserId: a.id, handle: c.handle, serviceId: c.serviceId, startAt: M0900 })
    await expect(
      createBookingRequest({ clientUserId: b.id, handle: c.handle, serviceId: c.serviceId, startAt: M0900 })
    ).rejects.toMatchObject({ status: 409 })
  })

  it('409s a time that sits outside every availability window', async () => {
    const c = await makeCoach()
    const client = await makeClient()
    // 12:00 New York (17:00Z) is past the 11:00 window end.
    const noon = new Date('2026-12-07T17:00:00.000Z')
    await expect(
      createBookingRequest({ clientUserId: client.id, handle: c.handle, serviceId: c.serviceId, startAt: noon })
    ).rejects.toMatchObject({ status: 409 })
  })

  it('two concurrent requests for the SAME slot: exactly one PENDING, the other 409', async () => {
    const c = await makeCoach()
    const a = await makeClient()
    const b = await makeClient()
    const results = await Promise.allSettled([
      createBookingRequest({ clientUserId: a.id, handle: c.handle, serviceId: c.serviceId, startAt: M0900 }),
      createBookingRequest({ clientUserId: b.id, handle: c.handle, serviceId: c.serviceId, startAt: M0900 }),
    ])
    const fulfilled = results.filter((r) => r.status === 'fulfilled')
    const rejected = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[]
    expect(fulfilled).toHaveLength(1)
    expect(rejected).toHaveLength(1)
    expect(rejected[0].reason).toMatchObject({ status: 409 })
    expect(await prisma.bookingRequest.count({ where: { coachUserId: c.userId, status: 'PENDING' } })).toBe(1)
  })

  it('404s an unknown or unpublished handle', async () => {
    const client = await makeClient()
    await expect(
      createBookingRequest({ clientUserId: client.id, handle: `no-such-${run}`, serviceId: 'x', startAt: M0900 })
    ).rejects.toMatchObject({ status: 404 })
    const hidden = await makeCoach({ published: false })
    await expect(
      createBookingRequest({ clientUserId: client.id, handle: hidden.handle, serviceId: hidden.serviceId, startAt: M0900 })
    ).rejects.toMatchObject({ status: 404 })
  })

  it('400s a coach booking themselves and creates no request', async () => {
    const c = await makeCoach()
    const err = await createBookingRequest({
      clientUserId: c.userId,
      handle: c.handle,
      serviceId: c.serviceId,
      startAt: M0900,
    }).catch((e) => e)
    expect(err).toBeInstanceOf(BookingError)
    expect(err.status).toBe(400)
    expect(await prisma.bookingRequest.count({ where: { coachUserId: c.userId } })).toBe(0)
  })

  it('400s a serviceId not owned by that coach', async () => {
    const c = await makeCoach()
    const other = await makeCoach()
    const client = await makeClient()
    await expect(
      createBookingRequest({ clientUserId: client.id, handle: c.handle, serviceId: other.serviceId, startAt: M0900 })
    ).rejects.toMatchObject({ status: 400 })
  })
})

describe('confirmBookingRequest', () => {
  async function pending(c: Awaited<ReturnType<typeof makeCoach>>, client: { id: string }, startAt = M0900) {
    return createBookingRequest({ clientUserId: client.id, handle: c.handle, serviceId: c.serviceId, startAt })
  }

  it('converts a PENDING request into a SCHEDULED appointment for the not-yet-engaged booker', async () => {
    const c = await makeCoach()
    const client = await makeClient()
    const req = await pending(c, client)
    notify.mockClear()
    const { request, appointment } = await confirmBookingRequest(c.userId, req.id)
    expect(appointment).toMatchObject({
      status: 'SCHEDULED',
      coachUserId: c.userId,
      clientUserId: client.id,
      title: 'Intro Session',
      createdByUserId: c.userId,
    })
    expect(appointment.startAt.toISOString()).toBe(M0900.toISOString())
    expect(appointment.endAt.toISOString()).toBe(M1000.toISOString())
    expect(request.status).toBe('CONFIRMED')
    expect(request.appointmentId).toBe(appointment.id)
    // The booker was never an engaged client; confirmation itself established it.
    expect(await prisma.coachAppointment.count({ where: { id: appointment.id } })).toBe(1)
    // Best-effort notice to the booker.
    expect(notify).toHaveBeenCalledTimes(1)
    expect(notify.mock.calls[0][0]).toMatchObject({ userId: client.id, category: 'bookings' })
    expect(notify.mock.calls[0][0].link).toBe(`/client/dashboard/my-coaches/${c.handle}`)
  })

  it('409s when the slot now overlaps another SCHEDULED appointment', async () => {
    const c = await makeCoach()
    const client = await makeClient()
    const req = await pending(c, client)
    // A SCHEDULED appointment lands on the slot after the request was made.
    await prisma.coachAppointment.create({
      data: { coachUserId: c.userId, title: 'Walk-in', startAt: M0900, endAt: M1000, status: 'SCHEDULED', createdByUserId: c.userId },
    })
    await expect(confirmBookingRequest(c.userId, req.id)).rejects.toMatchObject({ status: 409 })
    expect(await prisma.bookingRequest.findUniqueOrThrow({ where: { id: req.id } })).toMatchObject({ status: 'PENDING' })
  })

  it('404s another coach id and never reveals existence', async () => {
    const c = await makeCoach()
    const other = await makeCoach()
    const client = await makeClient()
    const req = await pending(c, client)
    await expect(confirmBookingRequest(other.userId, req.id)).rejects.toMatchObject({ status: 404 })
  })

  it('409s a request that is no longer PENDING', async () => {
    const c = await makeCoach()
    const client = await makeClient()
    const req = await pending(c, client)
    await confirmBookingRequest(c.userId, req.id)
    await expect(confirmBookingRequest(c.userId, req.id)).rejects.toMatchObject({ status: 409 })
  })
})

describe('declineBookingRequest', () => {
  it('moves PENDING to DECLINED and notifies the booker; another coach gets 404', async () => {
    const c = await makeCoach()
    const other = await makeCoach()
    const client = await makeClient()
    const req = await createBookingRequest({ clientUserId: client.id, handle: c.handle, serviceId: c.serviceId, startAt: M0900 })
    await expect(declineBookingRequest(other.userId, req.id)).rejects.toMatchObject({ status: 404 })
    notify.mockClear()
    const declined = await declineBookingRequest(c.userId, req.id)
    expect(declined.status).toBe('DECLINED')
    expect(notify).toHaveBeenCalledTimes(1)
    expect(notify.mock.calls[0][0]).toMatchObject({ userId: client.id })
    // Non-PENDING now -> 404 (fail closed, no oracle).
    await expect(declineBookingRequest(c.userId, req.id)).rejects.toMatchObject({ status: 404 })
  })
})

describe('withdrawBookingRequest', () => {
  it('moves PENDING to WITHDRAWN and notifies the coach; a non-booker gets 404', async () => {
    const c = await makeCoach()
    const client = await makeClient()
    const stranger = await makeClient()
    const req = await createBookingRequest({ clientUserId: client.id, handle: c.handle, serviceId: c.serviceId, startAt: M0900 })
    await expect(withdrawBookingRequest(stranger.id, req.id)).rejects.toMatchObject({ status: 404 })
    notify.mockClear()
    const withdrawn = await withdrawBookingRequest(client.id, req.id)
    expect(withdrawn.status).toBe('WITHDRAWN')
    expect(notify).toHaveBeenCalledTimes(1)
    expect(notify.mock.calls[0][0]).toMatchObject({ userId: c.userId })
  })
})

describe('list helpers', () => {
  it('coach list carries the client displayName and service title (fallback Member)', async () => {
    const c = await makeCoach()
    const named = await makeClient('Dana Q')
    const anon = await makeClient()
    await createBookingRequest({ clientUserId: named.id, handle: c.handle, serviceId: c.serviceId, startAt: M0900 })
    await createBookingRequest({ clientUserId: anon.id, handle: c.handle, serviceId: c.serviceId, startAt: M1000 })
    const rows = await listCoachBookingRequests(c.userId)
    expect(rows).toHaveLength(2)
    const byStart = rows.sort((a, b) => a.startAt.getTime() - b.startAt.getTime())
    expect(byStart[0]).toMatchObject({ clientDisplayName: 'Dana Q', serviceTitle: 'Intro Session' })
    expect(byStart[1].clientDisplayName).toBe('Member')
    const pendingOnly = await listCoachBookingRequests(c.userId, 'PENDING')
    expect(pendingOnly).toHaveLength(2)
    const confirmedOnly = await listCoachBookingRequests(c.userId, 'CONFIRMED')
    expect(confirmedOnly).toHaveLength(0)
  })

  it('client list carries the coach displayName and service title', async () => {
    const c = await makeCoach()
    const client = await makeClient('Mel')
    await createBookingRequest({ clientUserId: client.id, handle: c.handle, serviceId: c.serviceId, startAt: M0900 })
    const rows = await listClientBookingRequests(client.id)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ coachDisplayName: c.displayName, serviceTitle: 'Intro Session' })
  })
})

describe('BookingError', () => {
  it('carries a status', () => {
    const e = new BookingError(409, 'nope')
    expect(e).toBeInstanceOf(Error)
    expect(e.status).toBe(409)
    expect(e.name).toBe('BookingError')
    expect(e.message).toBe('nope')
  })
})

describe('student hub pendingBookings', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const hubLib = require('@/lib/coach/student-hub') as typeof import('@/lib/coach/student-hub')

  it('shows the client PENDING request for that coach, not a CONFIRMED one', async () => {
    const c = await makeCoach()
    const client = await makeClient('Hub Client')
    const pending = await createBookingRequest({ clientUserId: client.id, handle: c.handle, serviceId: c.serviceId, startAt: M0900 })
    const toConfirm = await createBookingRequest({ clientUserId: client.id, handle: c.handle, serviceId: c.serviceId, startAt: M1000 })
    await confirmBookingRequest(c.userId, toConfirm.id)

    const hub = await hubLib.coachStudentHub(client.id, c.profileId)
    expect(hub).not.toBeNull()
    expect(hub!.pendingBookings).toHaveLength(1)
    expect(hub!.pendingBookings[0]).toMatchObject({ id: pending.id, title: 'Intro Session' })
    expect(hub!.pendingBookings[0].startAt.toISOString()).toBe(M0900.toISOString())
    expect(hub!.pendingBookings[0].endAt.toISOString()).toBe(M1000.toISOString())
    // The confirmed one is an appointment, surfaced by upcomingAppointments instead.
    expect(hub!.upcomingAppointments.map((a) => a.startAt.toISOString())).toContain(M1000.toISOString())
  })

  it('does not leak another client or another coach PENDING request', async () => {
    const c = await makeCoach()
    const other = await makeCoach()
    const me = await makeClient()
    const them = await makeClient()
    await createBookingRequest({ clientUserId: them.id, handle: c.handle, serviceId: c.serviceId, startAt: M0900 })
    await createBookingRequest({ clientUserId: me.id, handle: other.handle, serviceId: other.serviceId, startAt: M0900 })
    const hub = await hubLib.coachStudentHub(me.id, c.profileId)
    expect(hub!.pendingBookings).toHaveLength(0)
  })
})
