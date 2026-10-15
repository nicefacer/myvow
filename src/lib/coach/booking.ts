/**
 * Slice 20b: client self-booking.
 *
 * A client requests one of a published coach's open service slots; the request
 * is PENDING until the coach acts. Confirmation converts it into a SCHEDULED
 * CoachAppointment -- and, unlike coach-initiated scheduling (Slice 20a), it
 * does NOT require the booker to already be an engaged client: the whole point
 * of self-booking is acquiring a not-yet-paid client, so confirmation itself
 * establishes the engagement. The coachClients gate is deliberately NOT used
 * here.
 *
 * Correctness: every state change runs under the SAME per-coach advisory lock
 * as the coach's own schedule writes (`coach-schedule:<coachUserId>`), so a
 * booking cannot slip between a concurrent availability/appointment write's
 * check and commit. The open-slot check is re-derived INSIDE the lock (a
 * point-in-time openSlots read from Task 2 is not safe against a concurrent
 * booker). Ownership is fail-closed: another coach's / another booker's id is a
 * 404, never a 403, so existence is never revealed.
 *
 * PHI: list rows expose only the other party's public displayName and the
 * service title -- never sealed User PII.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import type { BookingRequest, BookingRequestStatus, CoachAppointment, Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { notify } from '@/lib/notifications/notify'
import type { NotificationSeverity } from '@/lib/notifications/categories'
import { zonedParts, zonedToUtc } from '@/lib/coach/schedule-tz'

export class BookingError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message)
    this.name = 'BookingError'
  }
}

const DEFAULT_DURATION_MINUTES = 60
const MIN_MS = 60_000

type Tx = Prisma.TransactionClient

type Window = { dayOfWeek: number; startMinutes: number; endMinutes: number; timezone: string }

function validDate(d: unknown): d is Date {
  return d instanceof Date && !Number.isNaN(d.getTime())
}

/** The SAME lock key Slice 20a uses, so booking serialises with schedule writes. */
async function lockCoach(tx: Tx, coachUserId: string) {
  const key = `coach-schedule:${coachUserId}`
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`
}

/**
 * True when [startAt,endAt) sits wholly inside one of the coach's weekly
 * availability windows, interpreted in that window's own IANA timezone (the
 * same local-window math Task 2's slots.ts uses). A window never crosses local
 * midnight, so the start instant's local date fixes the window's date.
 */
function withinAvailability(windows: Window[], startAt: Date, endAt: Date): boolean {
  const s = startAt.getTime()
  const e = endAt.getTime()
  return windows.some((w) => {
    const p = zonedParts(startAt, w.timezone)
    const local = new Date(Date.UTC(p.y, p.m - 1, p.d))
    if (local.getUTCDay() !== w.dayOfWeek) return false
    const winStart = zonedToUtc(p.y, p.m, p.d, Math.floor(w.startMinutes / 60), w.startMinutes % 60, w.timezone).getTime()
    const winEnd = zonedToUtc(p.y, p.m, p.d, Math.floor(w.endMinutes / 60), w.endMinutes % 60, w.timezone).getTime()
    return s >= winStart && e <= winEnd
  })
}

/** Any time-off / SCHEDULED appointment / PENDING request that overlaps [startAt,endAt). */
async function slotTaken(tx: Tx, coachUserId: string, startAt: Date, endAt: Date): Promise<boolean> {
  const overlap = { coachUserId, startAt: { lt: endAt }, endAt: { gt: startAt } }
  const [timeOff, appointment, pending] = await Promise.all([
    tx.coachTimeOff.findFirst({ where: overlap, select: { id: true } }),
    tx.coachAppointment.findFirst({ where: { ...overlap, status: 'SCHEDULED' }, select: { id: true } }),
    tx.bookingRequest.findFirst({ where: { ...overlap, status: 'PENDING' }, select: { id: true } }),
  ])
  return Boolean(timeOff || appointment || pending)
}

/**
 * Best-effort notice to the coach's schedule inbox. Never throws. `bookings`
 * since Slice 25b (it was filed under `group`); a request still waiting on the
 * coach is an ACTION alert until she reads it.
 */
async function tellCoach(
  coachUserId: string,
  title: string,
  message: string,
  severity: NotificationSeverity = 'INFO'
) {
  try {
    await notify({
      userId: coachUserId,
      category: 'bookings',
      severity,
      title,
      message,
      link: '/coach/provider-dashboard/schedule',
    })
  } catch {
    console.warn('[coach-booking] coach notification failed')
  }
}

/** Best-effort notice to the booker, deep-linked to this coach's hub (Slice 20a pattern). Never throws. */
async function tellClient(coachUserId: string, clientUserId: string, title: string, message: string) {
  try {
    const profile = await prisma.coachProfile
      .findUnique({ where: { userId: coachUserId }, select: { handle: true } })
      .catch(() => null)
    const base = '/client/dashboard/my-coaches'
    await notify({
      userId: clientUserId,
      category: 'bookings',
      title,
      message,
      link: profile?.handle ? `${base}/${encodeURIComponent(profile.handle)}` : base,
    })
  } catch {
    console.warn('[coach-booking] client notification failed')
  }
}

function when(d: Date): string {
  return d.toISOString().replace('T', ' ').slice(0, 16) + ' UTC'
}

export interface CreateBookingInput {
  clientUserId: string
  handle: string
  serviceId: string
  startAt: Date
  note?: string | null
  clientTimezone?: string | null
}

export async function createBookingRequest(input: CreateBookingInput): Promise<BookingRequest> {
  if (!validDate(input.startAt)) throw new BookingError(400, 'A valid start time is required.')

  const profile = await prisma.coachProfile.findFirst({
    where: { handle: input.handle, isPublished: true },
    select: { id: true, userId: true },
  })
  if (!profile) throw new BookingError(404, 'Coach not found.')
  const coachUserId = profile.userId
  if (coachUserId === input.clientUserId) {
    throw new BookingError(400, 'You cannot book yourself.')
  }

  const service = await prisma.coachService.findFirst({
    where: { id: input.serviceId, profileId: profile.id },
    select: { id: true, title: true, durationMinutes: true },
  })
  if (!service) throw new BookingError(400, 'That service is not available.')

  const durationMin = service.durationMinutes ?? DEFAULT_DURATION_MINUTES
  const startAt = input.startAt
  const endAt = new Date(startAt.getTime() + durationMin * MIN_MS)
  const note = input.note?.trim() || null
  const clientTimezone = input.clientTimezone?.trim() || 'UTC'

  const created = await prisma.$transaction(async (tx) => {
    // Lock FIRST, then re-derive openness: the slot we validate is the slot we write.
    await lockCoach(tx, coachUserId)
    const windows = await tx.coachAvailability.findMany({
      where: { coachUserId },
      select: { dayOfWeek: true, startMinutes: true, endMinutes: true, timezone: true },
    })
    if (!withinAvailability(windows, startAt, endAt) || (await slotTaken(tx, coachUserId, startAt, endAt))) {
      throw new BookingError(409, 'That time is no longer available.')
    }
    return tx.bookingRequest.create({
      data: {
        coachUserId,
        clientUserId: input.clientUserId,
        serviceId: service.id,
        startAt,
        endAt,
        note,
        clientTimezone,
        status: 'PENDING',
      },
    })
  })

  await tellCoach(
    coachUserId,
    'New booking request',
    `A client requested "${service.title}" for ${when(startAt)}. Confirm or decline it on My Schedule.`,
    'ACTION'
  )
  return created
}

export async function confirmBookingRequest(
  coachUserId: string,
  id: string
): Promise<{ request: BookingRequest; appointment: CoachAppointment }> {
  const result = await prisma.$transaction(async (tx) => {
    await lockCoach(tx, coachUserId)
    // Owner-scoped read under the lock: another coach's id is a 404, never a 403.
    const request = await tx.bookingRequest.findFirst({ where: { id, coachUserId } })
    if (!request) throw new BookingError(404, 'Not found.')
    if (request.status !== 'PENDING') throw new BookingError(409, 'This request is no longer pending.')

    const clash = await tx.coachAppointment.findFirst({
      where: { coachUserId, status: 'SCHEDULED', startAt: { lt: request.endAt }, endAt: { gt: request.startAt } },
      select: { id: true },
    })
    if (clash) throw new BookingError(409, 'That time overlaps another appointment.')

    const service = await tx.coachService.findUnique({ where: { id: request.serviceId }, select: { title: true } })
    // NB: CoachAppointment carries no serviceId column (Task 1); the service
    // linkage lives on the BookingRequest (serviceId + appointmentId). The
    // service title is denormalised onto the appointment, matching Slice 20a.
    const appointment = await tx.coachAppointment.create({
      data: {
        coachUserId,
        clientUserId: request.clientUserId,
        title: service?.title ?? 'Session',
        startAt: request.startAt,
        endAt: request.endAt,
        status: 'SCHEDULED',
        createdByUserId: coachUserId,
      },
    })
    const updated = await tx.bookingRequest.update({
      where: { id: request.id },
      data: { status: 'CONFIRMED', appointmentId: appointment.id },
    })
    return { request: updated, appointment }
  })

  await tellClient(
    coachUserId,
    result.request.clientUserId,
    'Booking confirmed',
    `Your coach confirmed "${result.appointment.title}" for ${when(result.appointment.startAt)}.`
  )
  return result
}

export async function declineBookingRequest(coachUserId: string, id: string): Promise<BookingRequest> {
  const request = await prisma.$transaction(async (tx) => {
    await lockCoach(tx, coachUserId)
    const { count } = await tx.bookingRequest.updateMany({
      where: { id, coachUserId, status: 'PENDING' },
      data: { status: 'DECLINED' },
    })
    if (count === 0) throw new BookingError(404, 'Not found.')
    return tx.bookingRequest.findUniqueOrThrow({ where: { id } })
  })

  await tellClient(
    coachUserId,
    request.clientUserId,
    'Booking declined',
    `Your coach could not confirm the ${when(request.startAt)} time.`
  )
  return request
}

export async function withdrawBookingRequest(clientUserId: string, id: string): Promise<BookingRequest> {
  // Load the request to learn its coach for the lock, scoped to the booker so a
  // non-booker's id is a 404 before anything else happens.
  const owned = await prisma.bookingRequest.findFirst({ where: { id, clientUserId }, select: { coachUserId: true } })
  if (!owned) throw new BookingError(404, 'Not found.')
  const coachUserId = owned.coachUserId

  const request = await prisma.$transaction(async (tx) => {
    await lockCoach(tx, coachUserId)
    const { count } = await tx.bookingRequest.updateMany({
      where: { id, clientUserId, status: 'PENDING' },
      data: { status: 'WITHDRAWN' },
    })
    if (count === 0) throw new BookingError(404, 'Not found.')
    return tx.bookingRequest.findUniqueOrThrow({ where: { id } })
  })

  await tellCoach(
    coachUserId,
    'Booking request withdrawn',
    `A client withdrew their request for the ${when(request.startAt)} time.`
  )
  return request
}

// -------------------------------------------------------------------- listing

export type CoachRequestRow = {
  id: string
  status: BookingRequestStatus
  startAt: Date
  endAt: Date
  note: string | null
  clientTimezone: string
  serviceTitle: string
  clientDisplayName: string
  appointmentId: string | null
  createdAt: Date
}

export type ClientRequestRow = {
  id: string
  status: BookingRequestStatus
  startAt: Date
  endAt: Date
  note: string | null
  serviceTitle: string
  coachDisplayName: string
  appointmentId: string | null
  createdAt: Date
}

function displayName(name: string | null | undefined): string {
  return name?.trim() || 'Member'
}

export async function listCoachBookingRequests(
  coachUserId: string,
  status?: BookingRequestStatus
): Promise<CoachRequestRow[]> {
  const rows = await prisma.bookingRequest.findMany({
    where: { coachUserId, ...(status ? { status } : {}) },
    orderBy: { startAt: 'asc' },
    include: { service: { select: { title: true } }, client: { select: { displayName: true } } },
  })
  return rows.map((r) => ({
    id: r.id,
    status: r.status,
    startAt: r.startAt,
    endAt: r.endAt,
    note: r.note,
    clientTimezone: r.clientTimezone,
    serviceTitle: r.service.title,
    clientDisplayName: displayName(r.client.displayName),
    appointmentId: r.appointmentId,
    createdAt: r.createdAt,
  }))
}

export async function listClientBookingRequests(clientUserId: string): Promise<ClientRequestRow[]> {
  const rows = await prisma.bookingRequest.findMany({
    where: { clientUserId },
    orderBy: { startAt: 'asc' },
    include: { service: { select: { title: true } }, coach: { select: { displayName: true } } },
  })
  return rows.map((r) => ({
    id: r.id,
    status: r.status,
    startAt: r.startAt,
    endAt: r.endAt,
    note: r.note,
    serviceTitle: r.service.title,
    coachDisplayName: displayName(r.coach.displayName),
    appointmentId: r.appointmentId,
    createdAt: r.createdAt,
  }))
}
