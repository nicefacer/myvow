/**
 * Coach schedule: weekly availability, one-off time off, and appointments.
 *
 * Every function is scoped to the coach's own user id (owner-only: another
 * coach's row is a 404, never a 403, so existence is not revealed). An
 * appointment is either with an ENGAGED client (clientUserId must be in
 * coachClients(coach)) or coach-only with a free-text clientLabel. Overlap is
 * rejected against the coach's other SCHEDULED appointments. No charge happens
 * on booking (payment is a later slice).
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import type { AppointmentStatus, Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { coachClients } from '@/lib/coach/clients'
import { notify } from '@/lib/notifications/notify'
import { dashboardLink } from '@/lib/notifications/links'

export class ScheduleError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message)
    this.name = 'ScheduleError'
  }
}

// ---------------------------------------------------------------- availability

export type AvailabilityWindow = {
  dayOfWeek: number
  startMinutes: number
  endMinutes: number
  timezone: string
}

function validateWindow(w: AvailabilityWindow): void {
  const ok =
    Number.isInteger(w.dayOfWeek) &&
    w.dayOfWeek >= 0 &&
    w.dayOfWeek <= 6 &&
    Number.isInteger(w.startMinutes) &&
    Number.isInteger(w.endMinutes) &&
    w.startMinutes >= 0 &&
    w.startMinutes < w.endMinutes &&
    w.endMinutes <= 1440 &&
    typeof w.timezone === 'string' &&
    w.timezone.trim().length > 0 &&
    isIanaZone(w.timezone.trim())
  if (!ok) throw new ScheduleError(400, 'Invalid availability window.')
}

function isIanaZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat(undefined, { timeZone: tz })
    return true
  } catch {
    return false
  }
}

export async function getAvailability(coachUserId: string) {
  return prisma.coachAvailability.findMany({
    where: { coachUserId },
    orderBy: [{ dayOfWeek: 'asc' }, { startMinutes: 'asc' }],
  })
}

/** Replace the coach's whole weekly set atomically. */
export async function replaceAvailability(coachUserId: string, windows: AvailabilityWindow[]) {
  windows.forEach(validateWindow)
  await prisma.$transaction(async (tx) => {
    await lockCoach(tx, coachUserId)
    await tx.coachAvailability.deleteMany({ where: { coachUserId } })
    await tx.coachAvailability.createMany({
      data: windows.map((w) => ({
        coachUserId,
        dayOfWeek: w.dayOfWeek,
        startMinutes: w.startMinutes,
        endMinutes: w.endMinutes,
        timezone: w.timezone.trim(),
      })),
    })
  })
  return getAvailability(coachUserId)
}

// -------------------------------------------------------------------- time off

function validDate(d: unknown): d is Date {
  return d instanceof Date && !Number.isNaN(d.getTime())
}

export async function listTimeOff(coachUserId: string, from?: Date, to?: Date) {
  return prisma.coachTimeOff.findMany({
    where: {
      coachUserId,
      ...(from && validDate(from) ? { endAt: { gt: from } } : {}),
      ...(to && validDate(to) ? { startAt: { lt: to } } : {}),
    },
    orderBy: { startAt: 'asc' },
  })
}

export async function addTimeOff(
  coachUserId: string,
  input: { startAt: Date; endAt: Date; reason?: string | null }
) {
  if (!validDate(input.startAt) || !validDate(input.endAt) || input.endAt <= input.startAt) {
    throw new ScheduleError(400, 'Time off must end after it starts.')
  }
  return prisma.coachTimeOff.create({
    data: {
      coachUserId,
      startAt: input.startAt,
      endAt: input.endAt,
      reason: input.reason?.trim() || null,
    },
  })
}

/** Owner-only: another coach's id is a 404. */
export async function removeTimeOff(coachUserId: string, id: string): Promise<void> {
  const { count } = await prisma.coachTimeOff.deleteMany({ where: { id, coachUserId } })
  if (count === 0) throw new ScheduleError(404, 'Not found.')
}

// ---------------------------------------------------------------- appointments

export type AppointmentInput = {
  clientUserId?: string | null
  clientLabel?: string | null
  title: string
  startAt: Date
  endAt: Date
  notes?: string | null
  meetingLink?: string | null
  location?: string | null
}

export type AppointmentPatch = Partial<{
  title: string
  startAt: Date
  endAt: Date
  notes: string | null
  meetingLink: string | null
  location: string | null
  status: AppointmentStatus
}>

export async function listAppointments(coachUserId: string, from: Date, to: Date) {
  if (!validDate(from) || !validDate(to) || to <= from) {
    throw new ScheduleError(400, 'A valid from/to range is required.')
  }
  return prisma.coachAppointment.findMany({
    where: { coachUserId, startAt: { lt: to }, endAt: { gt: from } },
    orderBy: { startAt: 'asc' },
    include: { client: { select: { id: true, displayName: true } } },
  })
}

type Tx = Prisma.TransactionClient

/** Throws 409 when [startAt,endAt) intersects another SCHEDULED appointment of this coach. */
async function assertNoOverlap(
  tx: Tx,
  coachUserId: string,
  startAt: Date,
  endAt: Date,
  excludeId?: string
) {
  const clash = await tx.coachAppointment.findFirst({
    where: {
      coachUserId,
      status: 'SCHEDULED',
      startAt: { lt: endAt },
      endAt: { gt: startAt },
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
    select: { id: true },
  })
  if (clash) throw new ScheduleError(409, 'That time overlaps another appointment.')
}

/** Serialise a coach's appointment writes so check-then-write cannot race. */
async function lockCoach(tx: Tx, coachUserId: string) {
  const key = `coach-schedule:${coachUserId}`
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`
}

function clean(s: string | null | undefined): string | null {
  const t = s?.trim()
  return t ? t : null
}

function when(d: Date): string {
  return d.toISOString().replace('T', ' ').slice(0, 16) + ' UTC'
}

/**
 * Best-effort client notice (notice content only). Never throws.
 *
 * `to` overrides where it lands and under which switch. A delivered session
 * asks the client for a testimonial, which belongs on their testimonials page
 * under `reviews`, not on the coach hub under `bookings`: somebody who muted
 * booking email still wants to be asked how it went, and the two are
 * catalogued separately (events.ts: booking.completed, testimonial.session_invite).
 */
async function tellClient(
  coachUserId: string,
  clientUserId: string | null,
  title: string,
  message: string,
  to?: { category: 'bookings' | 'reviews'; severity?: 'INFO' | 'ACTION'; link: string }
) {
  if (!clientUserId) return
  try {
    // Deep-link to this coach's hub; fall back to the list when no handle resolves.
    const profile = await prisma.coachProfile
      .findUnique({ where: { userId: coachUserId }, select: { handle: true } })
      .catch(() => null)
    const base = '/client/dashboard/my-coaches'
    await notify({
      userId: clientUserId,
      category: to?.category ?? 'bookings',
      severity: to?.severity ?? 'INFO',
      title,
      message,
      link: to?.link ?? (profile?.handle ? `${base}/${encodeURIComponent(profile.handle)}` : base),
    })
  } catch {
    console.warn('[coach-schedule] client notification failed')
  }
}

/** Best-effort coach notice. Never throws, for the same reason as tellClient. */
async function tellCoach(coachUserId: string, title: string, message: string) {
  try {
    await notify({
      userId: coachUserId,
      category: 'bookings',
      title,
      message,
      link: dashboardLink('COACH', 'bookings'),
    })
  } catch {
    console.warn('[coach-schedule] coach notification failed')
  }
}

export async function createAppointment(coachUserId: string, input: AppointmentInput) {
  const title = input.title?.trim()
  if (!title) throw new ScheduleError(400, 'A title is required.')
  if (!validDate(input.startAt) || !validDate(input.endAt) || input.endAt <= input.startAt) {
    throw new ScheduleError(400, 'The appointment must end after it starts.')
  }

  let clientUserId: string | null = null
  let clientLabel: string | null = null
  if (input.clientUserId) {
    const clients = await coachClients(coachUserId)
    if (!clients.some((c) => c.userId === input.clientUserId)) {
      throw new ScheduleError(400, 'That person is not one of your clients.')
    }
    clientUserId = input.clientUserId
  } else {
    clientLabel = clean(input.clientLabel)
    if (!clientLabel) throw new ScheduleError(400, 'Choose a client or enter a label.')
  }

  const appt = await prisma.$transaction(async (tx) => {
    await lockCoach(tx, coachUserId)
    await assertNoOverlap(tx, coachUserId, input.startAt, input.endAt)
    return tx.coachAppointment.create({
      data: {
        coachUserId,
        clientUserId,
        clientLabel,
        title,
        startAt: input.startAt,
        endAt: input.endAt,
        notes: clean(input.notes),
        meetingLink: clean(input.meetingLink),
        location: clean(input.location),
        createdByUserId: coachUserId,
      },
    })
  })

  await tellClient(
    coachUserId,
    clientUserId,
    'New appointment scheduled',
    `Your coach scheduled "${title}" for ${when(appt.startAt)}.`
  )
  return appt
}

/** Owner-only: another coach's appointment id is a 404. */
export async function updateAppointment(coachUserId: string, id: string, patch: AppointmentPatch) {
  if (patch.title !== undefined && !patch.title.trim()) {
    throw new ScheduleError(400, 'A title is required.')
  }
  if (
    (patch.startAt !== undefined && !validDate(patch.startAt)) ||
    (patch.endAt !== undefined && !validDate(patch.endAt))
  ) {
    throw new ScheduleError(400, 'The appointment must end after it starts.')
  }

  const { existing, updated, status, timeChanged, reactivated } = await prisma.$transaction(
    async (tx) => {
      // Lock FIRST, then read: the row we reason about is the row we write.
      await lockCoach(tx, coachUserId)
      const existing = await tx.coachAppointment.findFirst({ where: { id, coachUserId } })
      if (!existing) throw new ScheduleError(404, 'Not found.')

      const startAt = patch.startAt ?? existing.startAt
      const endAt = patch.endAt ?? existing.endAt
      if (endAt <= startAt) {
        throw new ScheduleError(400, 'The appointment must end after it starts.')
      }
      const status = patch.status ?? existing.status
      const timeChanged =
        startAt.getTime() !== existing.startAt.getTime() ||
        endAt.getTime() !== existing.endAt.getTime()
      const reactivated = existing.status !== 'SCHEDULED' && status === 'SCHEDULED'

      // Only a SCHEDULED appointment occupies time.
      if (status === 'SCHEDULED' && (timeChanged || reactivated)) {
        await assertNoOverlap(tx, coachUserId, startAt, endAt, id)
      }
      // Write only what the patch actually carries, so a title-only patch can
      // never overwrite a concurrently changed time or status.
      const data: Prisma.CoachAppointmentUpdateManyMutationInput = {
        ...(patch.title !== undefined ? { title: patch.title.trim() } : {}),
        ...(patch.startAt !== undefined ? { startAt: patch.startAt } : {}),
        ...(patch.endAt !== undefined ? { endAt: patch.endAt } : {}),
        ...(patch.notes !== undefined ? { notes: clean(patch.notes) } : {}),
        ...(patch.meetingLink !== undefined ? { meetingLink: clean(patch.meetingLink) } : {}),
        ...(patch.location !== undefined ? { location: clean(patch.location) } : {}),
        ...(patch.status !== undefined ? { status: patch.status } : {}),
      }
      const { count } = await tx.coachAppointment.updateMany({
        where: { id, coachUserId },
        data,
      })
      if (count === 0) throw new ScheduleError(404, 'Not found.')
      const updated = await tx.coachAppointment.findUniqueOrThrow({ where: { id } })
      return { existing, updated, status, timeChanged, reactivated }
    }
  )

  if (status === 'CANCELLED' && existing.status !== 'CANCELLED') {
    await tellClient(
      coachUserId,
      updated.clientUserId,
      'Appointment cancelled',
      `Your coach cancelled "${updated.title}" on ${when(existing.startAt)}.`
    )
  } else if (status === 'COMPLETED' && existing.status !== 'COMPLETED') {
    // Delivery is the point a testimonial can be asked for, which is the step
    // the coach's workflow (register, store, booking, deliver, testimonial,
    // earn) had no moment for. Each side is told the thing it can act on.
    await tellClient(
      coachUserId,
      updated.clientUserId,
      'How did your session go?',
      `Your coach marked "${updated.title}" delivered. Telling others how it went helps them choose.`,
      { category: 'reviews', severity: 'ACTION', link: dashboardLink('MEMBER', 'testimonials') }
    )
    await tellCoach(
      coachUserId,
      'Session marked delivered',
      `"${updated.title}" is delivered. Your client has been asked for a testimonial.`
    )
  } else if (status === 'SCHEDULED' && (timeChanged || reactivated)) {
    await tellClient(
      coachUserId,
      updated.clientUserId,
      'Appointment rescheduled',
      `"${updated.title}" is now ${when(updated.startAt)}.`
    )
  }
  return updated
}
