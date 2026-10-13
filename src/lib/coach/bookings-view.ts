/**
 * The coach's own bookings view.
 *
 * The owner's invariant for this dashboard is that each page shares data with
 * the others, and names this pair: "My booking page will share data with my
 * schedule page on bookings so schedule page automatically set up booking
 * times and meeting times."
 *
 * That is satisfied by NOT duplicating. There is one dataset -- BookingRequest
 * converting into CoachAppointment, both written under the per-coach advisory
 * lock in lib/coach/booking.ts -- and this module is a second reader over it,
 * not a second store. A confirmed request becomes an appointment on the
 * schedule because that is the same row, so nothing has to be kept in sync and
 * there is no state in which the two pages disagree.
 *
 * PHI: display names and service titles only, the same selection
 * `listCoachBookingRequests` already makes.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import type { AppointmentStatus, BookingRequestStatus } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { listCoachBookingRequests, type CoachRequestRow } from '@/lib/coach/booking'

export interface BookingsOverview {
  /** Requests awaiting the coach's decision. The inbox. */
  pending: CoachRequestRow[]
  /** Everything else, newest session first. The log. */
  history: CoachRequestRow[]
  /** Confirmed sessions still ahead of now, from the shared schedule. */
  upcoming: UpcomingAppointment[]
  counts: {
    pending: number
    confirmed: number
    declined: number
    withdrawn: number
    completed: number
    upcoming: number
  }
}

export interface UpcomingAppointment {
  id: string
  title: string
  startAt: Date
  endAt: Date
  status: AppointmentStatus
  clientDisplayName: string
  meetingLink: string | null
  location: string | null
  /** True when this came from a client self-booking rather than the coach. */
  fromSelfBooking: boolean
}

function displayName(name: string | null | undefined): string {
  return name?.trim() || 'Member'
}

const PENDING: BookingRequestStatus = 'PENDING'

export async function readBookingsOverview(coachUserId: string): Promise<BookingsOverview> {
  const now = new Date()

  const [requests, appointments, completed] = await Promise.all([
    // One read for every status, then split here: four status-filtered
    // queries would be four round trips for the same rows.
    listCoachBookingRequests(coachUserId),
    prisma.coachAppointment.findMany({
      where: { coachUserId, status: 'SCHEDULED', endAt: { gt: now } },
      orderBy: { startAt: 'asc' },
      select: {
        id: true,
        title: true,
        startAt: true,
        endAt: true,
        status: true,
        meetingLink: true,
        location: true,
        clientLabel: true,
        client: { select: { displayName: true } },
        booking: { select: { id: true } },
      },
    }),
    prisma.coachAppointment.count({ where: { coachUserId, status: 'COMPLETED' } }),
  ])

  const pending = requests.filter((row) => row.status === PENDING)
  const history = requests
    .filter((row) => row.status !== PENDING)
    // listCoachBookingRequests orders ascending by startAt, which is right for
    // an inbox of upcoming requests and wrong for a log -- a log opens on what
    // just happened.
    .sort((a, b) => b.startAt.getTime() - a.startAt.getTime())

  const count = (status: BookingRequestStatus) =>
    requests.filter((row) => row.status === status).length

  return {
    pending,
    history,
    upcoming: appointments.map((row) => ({
      id: row.id,
      title: row.title,
      startAt: row.startAt,
      endAt: row.endAt,
      status: row.status,
      // A coach-only appointment has no client row; her own free-text label
      // stands in, and an unlabelled one is hers rather than a nameless
      // member's.
      clientDisplayName: row.client
        ? displayName(row.client.displayName)
        : row.clientLabel?.trim() || 'Blocked out',
      meetingLink: row.meetingLink,
      location: row.location,
      fromSelfBooking: Boolean(row.booking),
    })),
    counts: {
      pending: pending.length,
      confirmed: count('CONFIRMED'),
      declined: count('DECLINED'),
      withdrawn: count('WITHDRAWN'),
      completed,
      upcoming: appointments.length,
    },
  }
}
