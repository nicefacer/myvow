/**
 * The admin bookings log book.
 *
 * Every booking on the platform, as rows an admin can filter. The companion
 * to ./bookings.ts, which holds the aggregate panels.
 *
 * PRIVACY. displayName only, on both sides. Never an email, never a phone
 * number, never a sealed name read off User or UserPhi, and never the client's
 * free-text note -- a note is the client explaining what they want help with,
 * which is the most sensitive field on the row and is of no use to an admin
 * triaging bookings. `getIdentity` is not called here at all: this is an
 * operations tool, not a disclosure surface, and the repo's reveal path
 * (api/admin/identity/reveal) exists for the cases that genuinely need a name
 * and records that it happened.
 *
 * `listCoachBookingRequests` in lib/coach/booking.ts already models this
 * instinct for the coach's own view; this is the same selection for admins.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import type { BookingRequestStatus, Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'

export const BOOKING_LOG_PAGE_SIZE = 50
/** A hard ceiling, so a crafted `limit` cannot ask for the whole table. */
export const BOOKING_LOG_MAX_PAGE_SIZE = 200

export interface BookingLogFilters {
  status?: BookingRequestStatus
  /** Matches the coach's public display name, case-insensitively. */
  coach?: string
  /** Matches the service title, case-insensitively. */
  service?: string
  /** Inclusive lower bound on the session start. */
  from?: Date
  /** Exclusive upper bound on the session start. */
  to?: Date
  page?: number
  limit?: number
}

export interface BookingLogRow {
  id: string
  status: BookingRequestStatus
  /** ISO strings: these cross the server/client boundary. */
  startAt: string
  endAt: string
  createdAt: string
  serviceTitle: string
  coachDisplayName: string
  clientDisplayName: string
  clientTimezone: string
  /** Whether confirmation produced an appointment. */
  appointmentId: string | null
  /**
   * Whether the client left a note -- NOT the note. An admin needs to know a
   * request carried context; reading it is the coach's business.
   */
  hasNote: boolean
}

export interface BookingLogPage {
  rows: BookingLogRow[]
  total: number
  page: number
  pageSize: number
  totalPages: number
}

function displayName(name: string | null | undefined): string {
  return name?.trim() || 'Member'
}

/** Clamp a page size into range. A caller-supplied limit is never trusted. */
export function clampPageSize(value: unknown): number {
  const n = Number(value)
  if (!Number.isFinite(n) || n < 1) return BOOKING_LOG_PAGE_SIZE
  return Math.min(Math.floor(n), BOOKING_LOG_MAX_PAGE_SIZE)
}

export function clampPage(value: unknown): number {
  const n = Number(value)
  if (!Number.isFinite(n) || n < 1) return 1
  return Math.floor(n)
}

/**
 * Builds the Prisma filter.
 *
 * Exported so the shape is testable without a database -- the date-window and
 * blank-string handling are where a filter quietly matches everything.
 */
export function buildWhere(filters: BookingLogFilters): Prisma.BookingRequestWhereInput {
  const where: Prisma.BookingRequestWhereInput = {}

  if (filters.status) where.status = filters.status

  // A blank or whitespace-only filter is "no filter", not "match the empty
  // string" -- `contains: ''` matches every row and reads as a working filter
  // that is doing nothing.
  const coach = filters.coach?.trim()
  if (coach) where.coach = { displayName: { contains: coach, mode: 'insensitive' } }

  const service = filters.service?.trim()
  if (service) where.service = { title: { contains: service, mode: 'insensitive' } }

  const valid = (d: Date | undefined): Date | undefined =>
    d instanceof Date && !Number.isNaN(d.getTime()) ? d : undefined
  const from = valid(filters.from)
  const to = valid(filters.to)
  if (from || to) {
    where.startAt = { ...(from ? { gte: from } : {}), ...(to ? { lt: to } : {}) }
  }

  return where
}

export async function listBookingLog(filters: BookingLogFilters = {}): Promise<BookingLogPage> {
  const where = buildWhere(filters)
  const page = clampPage(filters.page)
  const pageSize = clampPageSize(filters.limit)

  const [rows, total] = await Promise.all([
    prisma.bookingRequest.findMany({
      where,
      // Newest session first: an admin opening a log book is looking at what
      // just happened, not at the oldest booking on the platform.
      orderBy: [{ startAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        status: true,
        startAt: true,
        endAt: true,
        createdAt: true,
        clientTimezone: true,
        note: true,
        appointmentId: true,
        service: { select: { title: true } },
        coach: { select: { displayName: true } },
        client: { select: { displayName: true } },
      },
    }),
    prisma.bookingRequest.count({ where }),
  ])

  return {
    rows: rows.map((row) => ({
      id: row.id,
      status: row.status,
      startAt: row.startAt.toISOString(),
      endAt: row.endAt.toISOString(),
      createdAt: row.createdAt.toISOString(),
      serviceTitle: row.service.title,
      coachDisplayName: displayName(row.coach.displayName),
      clientDisplayName: displayName(row.client.displayName),
      clientTimezone: row.clientTimezone,
      appointmentId: row.appointmentId,
      // The note is read to answer "was there one" and then dropped. It never
      // reaches the response.
      hasNote: Boolean(row.note && row.note.trim()),
    })),
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  }
}

/** Headline counts for the log book's summary strip. */
export async function bookingLogTotals(): Promise<{
  requests: number
  pending: number
  appointments: number
  completed: number
}> {
  const [requests, pending, appointments, completed] = await Promise.all([
    prisma.bookingRequest.count(),
    prisma.bookingRequest.count({ where: { status: 'PENDING' } }),
    prisma.coachAppointment.count(),
    prisma.coachAppointment.count({ where: { status: 'COMPLETED' } }),
  ])
  return { requests, pending, appointments, completed }
}
