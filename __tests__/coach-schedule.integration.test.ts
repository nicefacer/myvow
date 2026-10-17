/**
 * @jest-environment node
 */

/**
 * Coach schedule backend (availability, time off, appointments, student-hub
 * appointments) through the real routes against Postgres, session mocked.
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

const getServerSession = jest.fn()
jest.mock('next-auth', () => ({ getServerSession: (...a: unknown[]) => getServerSession(...a) }))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))
const notify = jest.fn().mockResolvedValue(undefined)
jest.mock('@/lib/notifications/notify', () => ({
  notify: (...a: unknown[]) => notify(...a),
  notifyMany: jest.fn(),
}))

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const availabilityRoute = require('@/app/api/coach/schedule/availability/route') as typeof import('@/app/api/coach/schedule/availability/route')
const timeOffRoute = require('@/app/api/coach/schedule/time-off/route') as typeof import('@/app/api/coach/schedule/time-off/route')
const timeOffItem = require('@/app/api/coach/schedule/time-off/[id]/route') as typeof import('@/app/api/coach/schedule/time-off/[id]/route')
const apptRoute = require('@/app/api/coach/schedule/appointments/route') as typeof import('@/app/api/coach/schedule/appointments/route')
const apptItem = require('@/app/api/coach/schedule/appointments/[id]/route') as typeof import('@/app/api/coach/schedule/appointments/[id]/route')
const { coachStudentHub } = require('@/lib/coach/student-hub') as typeof import('@/lib/coach/student-hub')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0

function actAs(userId: string | null) {
  getServerSession.mockResolvedValue(userId ? { user: { id: userId } } : null)
}
function jsonReq(method: string, body?: unknown, url = 'http://coach.localhost/api'): Request {
  return new Request(url, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}
const params = (id: string) => ({ params: Promise.resolve({ id }) })

/** A coach with a counselor registry row, and a client engaged via an ACTIVE enrolment. */
async function makeCoach(tag: string) {
  n += 1
  const user = await prisma.user.create({
    data: { email: `cs-coach-${tag}-${n}-${run}@example.test`, firstName: 'Co', lastName: tag, role: 'COACH' },
    select: { id: true },
  })
  const profile = await prisma.coachProfile.create({
    data: { userId: user.id, handle: `cs-${tag}-${n}-${run}`, displayName: `Coach ${tag}`, title: 'T', about: 'a' },
    select: { id: true },
  })
  return { userId: user.id, profileId: profile.id }
}

async function makeEngagedClient(coach: { userId: string }) {
  n += 1
  const client = await prisma.user.create({
    data: {
      email: `cs-client-${n}-${run}@example.test`,
      firstName: 'Cl',
      lastName: `${n}`,
      displayName: `Client ${n}`,
      role: 'MEMBER',
    },
    select: { id: true },
  })
  const course = await prisma.coachCourse.create({
    data: { ownerUserId: coach.userId, title: `Course ${n}`, slug: `cs-course-${n}-${run}` },
    select: { id: true },
  })
  await prisma.coachCourseEnrollment.create({
    data: { userId: client.id, courseId: course.id, status: 'ACTIVE' },
  })
  return client
}

async function makeStranger() {
  n += 1
  return prisma.user.create({
    data: { email: `cs-stranger-${n}-${run}@example.test`, firstName: 'St', lastName: 'x', role: 'MEMBER' },
    select: { id: true },
  })
}

const FUTURE = Date.now() + 10 * 24 * 3600 * 1000
const at = (minutes: number) => new Date(FUTURE + minutes * 60_000).toISOString()

beforeEach(() => {
  notify.mockClear()
})

describe('availability', () => {
  it('fails closed for signed-out and non-coach users', async () => {
    actAs(null)
    expect((await availabilityRoute.GET()).status).toBe(401)
    const m = await makeStranger()
    actAs(m.id)
    expect((await availabilityRoute.GET()).status).toBe(403)
  })

  it('PUT replaces the whole weekly set and GET returns it', async () => {
    const coach = await makeCoach('av')
    actAs(coach.userId)
    const first = await availabilityRoute.PUT(
      jsonReq('PUT', {
        windows: [
          { dayOfWeek: 1, startMinutes: 540, endMinutes: 720, timezone: 'America/Chicago' },
          { dayOfWeek: 3, startMinutes: 600, endMinutes: 900, timezone: 'America/Chicago' },
        ],
      })
    )
    expect(first.status).toBe(200)
    const second = await availabilityRoute.PUT(
      jsonReq('PUT', { windows: [{ dayOfWeek: 5, startMinutes: 480, endMinutes: 600, timezone: 'America/Chicago' }] })
    )
    expect(second.status).toBe(200)
    const got = await (await availabilityRoute.GET()).json()
    expect(got.availability).toHaveLength(1)
    expect(got.availability[0]).toMatchObject({ dayOfWeek: 5, startMinutes: 480, endMinutes: 600 })
  })

  it('rejects invalid windows and leaves the existing set intact', async () => {
    const coach = await makeCoach('avbad')
    actAs(coach.userId)
    await availabilityRoute.PUT(
      jsonReq('PUT', { windows: [{ dayOfWeek: 2, startMinutes: 60, endMinutes: 120, timezone: 'UTC' }] })
    )
    for (const bad of [
      { dayOfWeek: 7, startMinutes: 60, endMinutes: 120 },
      { dayOfWeek: 2, startMinutes: 120, endMinutes: 120 },
      { dayOfWeek: 2, startMinutes: 300, endMinutes: 200 },
      { dayOfWeek: 2, startMinutes: 0, endMinutes: 1441 },
    ]) {
      const res = await availabilityRoute.PUT(jsonReq('PUT', { windows: [{ ...bad, timezone: 'UTC' }] }))
      expect(res.status).toBe(400)
    }
    const got = await (await availabilityRoute.GET()).json()
    expect(got.availability).toHaveLength(1)
  })

  it('rejects an unknown IANA timezone and keeps the existing set', async () => {
    const coach = await makeCoach('avtz')
    actAs(coach.userId)
    await availabilityRoute.PUT(
      jsonReq('PUT', { windows: [{ dayOfWeek: 2, startMinutes: 60, endMinutes: 120, timezone: 'UTC' }] })
    )
    const res = await availabilityRoute.PUT(
      jsonReq('PUT', { windows: [{ dayOfWeek: 2, startMinutes: 60, endMinutes: 120, timezone: 'Mars/Olympus' }] })
    )
    expect(res.status).toBe(400)
    expect((await (await availabilityRoute.GET()).json()).availability).toHaveLength(1)
  })

  it('keeps each coach own availability separate', async () => {
    const a = await makeCoach('ava')
    const b = await makeCoach('avb')
    actAs(a.userId)
    await availabilityRoute.PUT(
      jsonReq('PUT', { windows: [{ dayOfWeek: 1, startMinutes: 60, endMinutes: 120, timezone: 'UTC' }] })
    )
    actAs(b.userId)
    expect((await (await availabilityRoute.GET()).json()).availability).toHaveLength(0)
  })
})

describe('time off', () => {
  it('adds, validates, and removes owner-only', async () => {
    const a = await makeCoach('toa')
    const b = await makeCoach('tob')
    actAs(a.userId)
    const bad = await timeOffRoute.POST(jsonReq('POST', { startAt: at(60), endAt: at(30) }))
    expect(bad.status).toBe(400)
    const ok = await timeOffRoute.POST(jsonReq('POST', { startAt: at(0), endAt: at(60), reason: 'Trip' }))
    expect(ok.status).toBe(201)
    const { timeOff } = await ok.json()
    expect(timeOff.reason).toBe('Trip')

    actAs(b.userId)
    expect((await timeOffItem.DELETE(jsonReq('DELETE'), params(timeOff.id))).status).toBe(404)
    expect(await prisma.coachTimeOff.count({ where: { id: timeOff.id } })).toBe(1)

    actAs(a.userId)
    expect((await timeOffItem.DELETE(jsonReq('DELETE'), params(timeOff.id))).status).toBe(200)
    expect(await prisma.coachTimeOff.count({ where: { id: timeOff.id } })).toBe(0)
  })
})

describe('appointments', () => {
  it('400s a clientUserId that is not one of the coach clients', async () => {
    const coach = await makeCoach('ap1')
    const stranger = await makeStranger()
    actAs(coach.userId)
    const res = await apptRoute.POST(
      jsonReq('POST', { clientUserId: stranger.id, title: 'Intro', startAt: at(0), endAt: at(60) })
    )
    expect(res.status).toBe(400)
    expect(notify).not.toHaveBeenCalled()
    expect(await prisma.coachAppointment.count({ where: { coachUserId: coach.userId } })).toBe(0)
  })

  it('400s when neither a client nor a label is given, and on a bad time range', async () => {
    const coach = await makeCoach('ap2')
    actAs(coach.userId)
    expect((await apptRoute.POST(jsonReq('POST', { title: 'X', startAt: at(0), endAt: at(60) }))).status).toBe(400)
    expect(
      (await apptRoute.POST(jsonReq('POST', { clientLabel: 'Walk-in', title: 'X', startAt: at(60), endAt: at(0) }))).status
    ).toBe(400)
  })

  it('creates for an engaged client and notifies that client', async () => {
    const coach = await makeCoach('ap3')
    const client = await makeEngagedClient(coach)
    actAs(coach.userId)
    const res = await apptRoute.POST(
      jsonReq('POST', { clientUserId: client.id, title: 'Check-in', startAt: at(0), endAt: at(60) })
    )
    expect(res.status).toBe(201)
    const { appointment } = await res.json()
    expect(appointment).toMatchObject({
      clientUserId: client.id,
      coachUserId: coach.userId,
      createdByUserId: coach.userId,
      status: 'SCHEDULED',
    })
    expect(notify).toHaveBeenCalledTimes(1)
    expect(notify.mock.calls[0][0]).toMatchObject({
      userId: client.id,
      category: 'bookings',
    })
    const handle = (await prisma.coachProfile.findUniqueOrThrow({ where: { userId: coach.userId } })).handle
    expect(notify.mock.calls[0][0].link).toBe(`/client/dashboard/my-coaches/${handle}`)
  })

  it('creates a coach-only appointment from a label without notifying', async () => {
    const coach = await makeCoach('ap4')
    actAs(coach.userId)
    const res = await apptRoute.POST(
      jsonReq('POST', { clientLabel: 'Prospect call', title: 'Discovery', startAt: at(0), endAt: at(30) })
    )
    expect(res.status).toBe(201)
    const { appointment } = await res.json()
    expect(appointment.clientUserId).toBeNull()
    expect(appointment.clientLabel).toBe('Prospect call')
    expect(notify).not.toHaveBeenCalled()
  })

  it('still creates the appointment when notify throws', async () => {
    const coach = await makeCoach('ap5')
    const client = await makeEngagedClient(coach)
    notify.mockRejectedValueOnce(new Error('boom'))
    actAs(coach.userId)
    const res = await apptRoute.POST(
      jsonReq('POST', { clientUserId: client.id, title: 'Resilient', startAt: at(0), endAt: at(60) })
    )
    expect(res.status).toBe(201)
  })

  it('409s an overlapping SCHEDULED appointment, allows back-to-back, ignores cancelled', async () => {
    const coach = await makeCoach('ap6')
    actAs(coach.userId)
    const base = await apptRoute.POST(jsonReq('POST', { clientLabel: 'A', title: 'A', startAt: at(0), endAt: at(60) }))
    const { appointment } = await base.json()

    const overlap = await apptRoute.POST(jsonReq('POST', { clientLabel: 'B', title: 'B', startAt: at(30), endAt: at(90) }))
    expect(overlap.status).toBe(409)
    const inside = await apptRoute.POST(jsonReq('POST', { clientLabel: 'B', title: 'B', startAt: at(10), endAt: at(20) }))
    expect(inside.status).toBe(409)

    const adjacent = await apptRoute.POST(jsonReq('POST', { clientLabel: 'C', title: 'C', startAt: at(60), endAt: at(120) }))
    expect(adjacent.status).toBe(201)

    await apptItem.PATCH(jsonReq('PATCH', { status: 'CANCELLED' }), params(appointment.id))
    const reuse = await apptRoute.POST(jsonReq('POST', { clientLabel: 'D', title: 'D', startAt: at(0), endAt: at(60) }))
    expect(reuse.status).toBe(201)
  })

  it('does not treat another coach appointments as overlap', async () => {
    const a = await makeCoach('ap7a')
    const b = await makeCoach('ap7b')
    actAs(a.userId)
    await apptRoute.POST(jsonReq('POST', { clientLabel: 'A', title: 'A', startAt: at(0), endAt: at(60) }))
    actAs(b.userId)
    const res = await apptRoute.POST(jsonReq('POST', { clientLabel: 'B', title: 'B', startAt: at(0), endAt: at(60) }))
    expect(res.status).toBe(201)
  })

  it('PATCH cancel notifies the client; reschedule re-checks overlap and notifies', async () => {
    const coach = await makeCoach('ap8')
    const client = await makeEngagedClient(coach)
    actAs(coach.userId)
    const mk = async (label: string, s: number, e: number, clientUserId?: string) =>
      (
        await (
          await apptRoute.POST(
            jsonReq('POST', {
              title: label,
              startAt: at(s),
              endAt: at(e),
              ...(clientUserId ? { clientUserId } : { clientLabel: label }),
            })
          )
        ).json()
      ).appointment
    const mine = await mk('Mine', 0, 60, client.id)
    const other = await mk('Other', 120, 180)
    notify.mockClear()

    // Reschedule into the other appointment's slot -> 409, no notice.
    const clash = await apptItem.PATCH(jsonReq('PATCH', { startAt: at(130), endAt: at(190) }), params(mine.id))
    expect(clash.status).toBe(409)
    expect(notify).not.toHaveBeenCalled()

    // Reschedule into a free slot -> ok + notice.
    const moved = await apptItem.PATCH(jsonReq('PATCH', { startAt: at(300), endAt: at(360) }), params(mine.id))
    expect(moved.status).toBe(200)
    expect(notify).toHaveBeenCalledTimes(1)
    expect(notify.mock.calls[0][0]).toMatchObject({ userId: client.id })

    // Move onto its own previous slot is fine (self excluded) and complete works.
    const done = await apptItem.PATCH(jsonReq('PATCH', { status: 'COMPLETED' }), params(mine.id))
    expect(done.status).toBe(200)
    expect((await done.json()).appointment.status).toBe('COMPLETED')

    // Cancel the coach-only one: no client, no notice.
    notify.mockClear()
    expect((await apptItem.PATCH(jsonReq('PATCH', { status: 'CANCELLED' }), params(other.id))).status).toBe(200)
    expect(notify).not.toHaveBeenCalled()

    // Cancel a client appointment -> notice.
    const again = await mk('Again', 500, 560, client.id)
    notify.mockClear()
    expect((await apptItem.PATCH(jsonReq('PATCH', { status: 'CANCELLED' }), params(again.id))).status).toBe(200)
    expect(notify).toHaveBeenCalledTimes(1)
  })

  it('PATCH is owner-only: another coach gets 404 and nothing changes', async () => {
    const a = await makeCoach('ap9a')
    const b = await makeCoach('ap9b')
    actAs(a.userId)
    const { appointment } = await (
      await apptRoute.POST(jsonReq('POST', { clientLabel: 'A', title: 'Keep', startAt: at(0), endAt: at(60) }))
    ).json()
    actAs(b.userId)
    const res = await apptItem.PATCH(jsonReq('PATCH', { status: 'CANCELLED', title: 'hijack' }), params(appointment.id))
    expect(res.status).toBe(404)
    const row = await prisma.coachAppointment.findUniqueOrThrow({ where: { id: appointment.id } })
    expect(row.status).toBe('SCHEDULED')
    expect(row.title).toBe('Keep')
  })

  it('a title-only PATCH leaves time and status alone and never resurrects a cancelled appointment', async () => {
    const coach = await makeCoach('ap11')
    actAs(coach.userId)
    const { appointment } = await (
      await apptRoute.POST(jsonReq('POST', { clientLabel: 'A', title: 'Orig', startAt: at(0), endAt: at(60) }))
    ).json()
    const titleOnly = await apptItem.PATCH(jsonReq('PATCH', { title: 'Renamed' }), params(appointment.id))
    expect(titleOnly.status).toBe(200)
    const row = await prisma.coachAppointment.findUniqueOrThrow({ where: { id: appointment.id } })
    expect(row.title).toBe('Renamed')
    expect(row.startAt.toISOString()).toBe(appointment.startAt)
    expect(row.endAt.toISOString()).toBe(appointment.endAt)
    expect(row.status).toBe('SCHEDULED')

    await apptItem.PATCH(jsonReq('PATCH', { status: 'CANCELLED' }), params(appointment.id))
    // Another appointment now occupies the cancelled slot.
    await apptRoute.POST(jsonReq('POST', { clientLabel: 'B', title: 'B', startAt: at(0), endAt: at(60) }))
    const rename = await apptItem.PATCH(jsonReq('PATCH', { title: 'Still cancelled' }), params(appointment.id))
    expect(rename.status).toBe(200)
    expect((await prisma.coachAppointment.findUniqueOrThrow({ where: { id: appointment.id } })).status).toBe('CANCELLED')
    // Only an explicit status:SCHEDULED reactivates, and it re-checks overlap.
    const revive = await apptItem.PATCH(jsonReq('PATCH', { status: 'SCHEDULED' }), params(appointment.id))
    expect(revive.status).toBe(409)
    expect((await prisma.coachAppointment.findUniqueOrThrow({ where: { id: appointment.id } })).status).toBe('CANCELLED')
  })

  it('accepts only http(s) meeting links', async () => {
    const coach = await makeCoach('ap12')
    actAs(coach.userId)
    const bad = await apptRoute.POST(
      jsonReq('POST', { clientLabel: 'A', title: 'X', startAt: at(0), endAt: at(60), meetingLink: 'javascript:alert(1)' })
    )
    expect(bad.status).toBe(400)
    const good = await apptRoute.POST(
      jsonReq('POST', { clientLabel: 'A', title: 'X', startAt: at(0), endAt: at(60), meetingLink: 'https://meet.example.test/room' })
    )
    expect(good.status).toBe(201)
    const { appointment } = await good.json()
    expect(appointment.meetingLink).toBe('https://meet.example.test/room')

    for (const link of ['javascript:alert(1)', 'data:text/html,hi', 'not a url']) {
      const res = await apptItem.PATCH(jsonReq('PATCH', { meetingLink: link }), params(appointment.id))
      expect(res.status).toBe(400)
    }
    const ok = await apptItem.PATCH(jsonReq('PATCH', { meetingLink: 'http://meet.example.test/x' }), params(appointment.id))
    expect(ok.status).toBe(200)
    const cleared = await apptItem.PATCH(jsonReq('PATCH', { meetingLink: '' }), params(appointment.id))
    expect(cleared.status).toBe(200)
    expect((await cleared.json()).appointment.meetingLink).toBeNull()
  })

  it('GET ?from=&to= returns only this coach appointments within the range', async () => {
    const a = await makeCoach('ap10a')
    const b = await makeCoach('ap10b')
    actAs(b.userId)
    await apptRoute.POST(jsonReq('POST', { clientLabel: 'Other coach', title: 'Theirs', startAt: at(0), endAt: at(60) }))
    actAs(a.userId)
    await apptRoute.POST(jsonReq('POST', { clientLabel: 'In', title: 'In range', startAt: at(0), endAt: at(60) }))
    await apptRoute.POST(jsonReq('POST', { clientLabel: 'Out', title: 'Out of range', startAt: at(5000), endAt: at(5060) }))

    const url = `http://coach.localhost/api?from=${encodeURIComponent(at(-60))}&to=${encodeURIComponent(at(1000))}`
    const res = await apptRoute.GET(jsonReq('GET', undefined, url))
    expect(res.status).toBe(200)
    const { appointments } = await res.json()
    expect(appointments.map((x: { title: string }) => x.title)).toEqual(['In range'])

    const missing = await apptRoute.GET(jsonReq('GET'))
    expect(missing.status).toBe(400)
  })

  it('marking a session delivered asks the client for a testimonial and tells the coach', async () => {
    const coach = await makeCoach('ap11')
    const client = await makeEngagedClient(coach)
    actAs(coach.userId)
    const { appointment } = await (
      await apptRoute.POST(
        jsonReq('POST', { clientUserId: client.id, title: 'Delivered one', startAt: at(0), endAt: at(60) })
      )
    ).json()
    notify.mockClear()

    const res = await apptItem.PATCH(jsonReq('PATCH', { status: 'COMPLETED' }), params(appointment.id))
    expect(res.status).toBe(200)
    expect(notify).toHaveBeenCalledTimes(2)

    // The client is asked how it went, under `reviews` rather than `bookings`:
    // somebody who muted booking email still wants to be asked. It is an
    // ACTION because something waits on them, and it lands on the page where
    // they can do it.
    const toClient = notify.mock.calls.map((c) => c[0]).find((c) => c.userId === client.id)
    expect(toClient).toMatchObject({
      category: 'reviews',
      severity: 'ACTION',
      link: '/client/dashboard/testimonials',
    })
    expect(toClient.title).toMatch(/how did your session go/i)

    // The coach gets the record of delivery, on her own bookings page.
    const toCoach = notify.mock.calls.map((c) => c[0]).find((c) => c.userId === coach.userId)
    expect(toCoach).toMatchObject({ category: 'bookings', link: '/coach/provider-dashboard/bookings' })
    expect(toCoach.title).toMatch(/delivered/i)

    // Marking it again changes nothing and asks nobody twice.
    notify.mockClear()
    expect((await apptItem.PATCH(jsonReq('PATCH', { status: 'COMPLETED' }), params(appointment.id))).status).toBe(200)
    expect(notify).not.toHaveBeenCalled()
  })

  it('a delivered appointment still notifies nobody when there is no client', async () => {
    const coach = await makeCoach('ap12')
    actAs(coach.userId)
    const { appointment } = await (
      await apptRoute.POST(
        jsonReq('POST', { clientLabel: 'Walk-in', title: 'Coach only', startAt: at(0), endAt: at(60) })
      )
    ).json()
    notify.mockClear()
    expect((await apptItem.PATCH(jsonReq('PATCH', { status: 'COMPLETED' }), params(appointment.id))).status).toBe(200)
    // Only the coach: there is no client to ask for a testimonial.
    expect(notify).toHaveBeenCalledTimes(1)
    expect(notify.mock.calls[0][0]).toMatchObject({ userId: coach.userId, category: 'bookings' })
  })
})

describe('student hub appointments', () => {
  it('lists the client upcoming SCHEDULED appointments with that coach only', async () => {
    const coach = await makeCoach('hub')
    const otherCoach = await makeCoach('hubo')
    const client = await makeEngagedClient(coach)
    await prisma.coachAppointment.create({
      data: {
        coachUserId: otherCoach.userId,
        clientUserId: client.id,
        title: 'Elsewhere',
        startAt: new Date(FUTURE),
        endAt: new Date(FUTURE + 3600_000),
        createdByUserId: otherCoach.userId,
      },
    })
    actAs(coach.userId)
    const mk = (title: string, s: number, e: number) =>
      apptRoute.POST(jsonReq('POST', { clientUserId: client.id, title, startAt: at(s), endAt: at(e) }))
    await mk('Later', 600, 660)
    const sooner = await (await mk('Sooner', 0, 60)).json()
    const cancelled = await (await mk('Cancelled', 1000, 1060)).json()
    await apptItem.PATCH(jsonReq('PATCH', { status: 'CANCELLED' }), params(cancelled.appointment.id))
    // Past appointment (direct insert; the API range checks only start<end).
    await prisma.coachAppointment.create({
      data: {
        coachUserId: coach.userId,
        clientUserId: client.id,
        title: 'Past',
        startAt: new Date(Date.now() - 7200_000),
        endAt: new Date(Date.now() - 3600_000),
        createdByUserId: coach.userId,
      },
    })

    // In progress: started in the past, ends in the future -> still shown (first).
    await prisma.coachAppointment.create({
      data: {
        coachUserId: coach.userId,
        clientUserId: client.id,
        title: 'Now',
        startAt: new Date(Date.now() - 600_000),
        endAt: new Date(Date.now() + 1_800_000),
        createdByUserId: coach.userId,
      },
    })

    const hub = await coachStudentHub(client.id, coach.profileId)
    expect(hub).not.toBeNull()
    expect(hub!.upcomingAppointments.map((a) => a.title)).toEqual(['Now', 'Sooner', 'Later'])
    expect(hub!.upcomingAppointments[1].id).toBe(sooner.appointment.id)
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
