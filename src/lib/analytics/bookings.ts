/**
 * Bookings analytics for the admin log book.
 *
 * Written in the shape of ./queries.ts, and for the same reason: a fixed
 * registry of statements each written and reviewed once, with no free-text
 * query parameter and no parameter that names a column or a table. A general
 * query interface over this data cannot be safely allowlisted, because the
 * next query nobody reviewed is the one that joins to a client's note.
 *
 * WHY SUPPRESSION IS NOT OPTIONAL HERE. A booking names a coach, a client, a
 * service and a time. "Bookings by coach, this month, declined" on a platform
 * with four coaches is four people's calendars with a count() around them, and
 * removing the names does not help -- the cohort itself identifies them. So
 * every bucket goes through suppressSmallCells, including its complementary
 * pass, which is the step that stops a withheld cell being recovered by
 * subtracting its siblings from the total.
 *
 * Rates are derived ONLY from fully visible buckets. A confirmation rate
 * computed over a suppressed numerator and a visible denominator hands back
 * the number suppression just withheld, which is the subtler version of the
 * same leak.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { Prisma } from '@prisma/client'
import {
  suppressSmallCells,
  suppressionSummary,
  type SuppressedBucket,
} from '@/lib/analytics/suppression'
import { prisma } from '@/lib/prisma'

export interface BookingQueryResult {
  query: string
  description: string
  /** What the buckets are, for an axis label. */
  dimension: string
  buckets: SuppressedBucket[]
  suppression: { total: number; withheld: number }
}

interface RawBucket {
  key: string | null
  count: bigint | number
}

/**
 * The reviewed statements.
 *
 * `Prisma.sql` rather than string concatenation, and none of them takes a
 * parameter -- the strongest form of "nothing can be interpolated into this at
 * call time".
 *
 * Each statement is held as a THUNK rather than a built Prisma.Sql, so that
 * importing this module builds nothing. That keeps the eleven statements off
 * the cost of every import, and it keeps the metadata (names, descriptions,
 * the rate arithmetic below) readable from anywhere -- Prisma.sql does not
 * exist in the client's browser build and throws the moment it is called
 * there.
 *
 * Dates are truncated to month everywhere a date appears, matching the rule
 * in ./queries.ts. Weekday and hour are deliberately NOT dates: they are
 * cyclical demand signals that carry no calendar position, so bucketing them
 * reveals when a coach is busy, not when a named person had an appointment.
 */
const REGISTRY: Record<string, { description: string; dimension: string; sql: () => Prisma.Sql }> = {
  requests_by_status_month: {
    description: 'Booking requests per month, by status.',
    dimension: 'Month and status',
    sql: () => Prisma.sql`
      SELECT to_char(date_trunc('month', "createdAt"), 'YYYY-MM') || ' ' || "status"::text AS key,
             count(*) AS count
      FROM "booking_requests"
      GROUP BY 1
      ORDER BY 1
    `,
  },

  request_outcomes: {
    description:
      'Booking requests by status over all time -- the confirm / decline / withdraw mix.',
    dimension: 'Status',
    sql: () => Prisma.sql`
      SELECT "status"::text AS key, count(*) AS count
      FROM "booking_requests"
      GROUP BY 1
      ORDER BY 1
    `,
  },

  requests_by_weekday: {
    description: 'Which days of the week clients ask to be seen on.',
    dimension: 'Day of week',
    sql: () => Prisma.sql`
      SELECT to_char("startAt", 'ID Day') AS key, count(*) AS count
      FROM "booking_requests"
      GROUP BY 1
      ORDER BY 1
    `,
  },

  requests_by_hour: {
    description:
      'Which hours clients ask for, in UTC. Not converted to a local zone: one chart cannot be in several zones at once, and converting to the viewing admin zone would make the same data read differently depending on who opened the page.',
    dimension: 'Hour (UTC)',
    sql: () => Prisma.sql`
      SELECT lpad(extract(hour FROM "startAt")::text, 2, '0') || ':00' AS key,
             count(*) AS count
      FROM "booking_requests"
      GROUP BY 1
      ORDER BY 1
    `,
  },

  requests_by_service: {
    description: 'Which services get booked.',
    dimension: 'Service',
    sql: () => Prisma.sql`
      SELECT s."title" AS key, count(*) AS count
      FROM "booking_requests" r
      JOIN "coach_services" s ON s."id" = r."serviceId"
      GROUP BY 1
      ORDER BY 2 DESC, 1
    `,
  },

  requests_by_coach: {
    description:
      'Which coaches get booked, by public display name. A coach below the cohort floor is withheld -- a bucket of one is that coach and that client.',
    dimension: 'Coach',
    sql: () => Prisma.sql`
      SELECT coalesce(u."displayName", 'Coach') AS key, count(*) AS count
      FROM "booking_requests" r
      JOIN "User" u ON u."id" = r."coachUserId"
      GROUP BY 1
      ORDER BY 2 DESC, 1
    `,
  },

  time_to_decision: {
    description:
      'How long a request waits before the coach acts on it. Bucketed, not averaged: one coach who took a fortnight moves a mean and tells you nothing about the shape.',
    dimension: 'Time to decision',
    sql: () => Prisma.sql`
      SELECT CASE
               WHEN "updatedAt" - "createdAt" < interval '1 hour'  THEN '1. under 1h'
               WHEN "updatedAt" - "createdAt" < interval '6 hours' THEN '2. 1-6h'
               WHEN "updatedAt" - "createdAt" < interval '1 day'   THEN '3. 6-24h'
               WHEN "updatedAt" - "createdAt" < interval '3 days'  THEN '4. 1-3d'
               ELSE '5. over 3d'
             END AS key,
             count(*) AS count
      FROM "booking_requests"
      WHERE "status" <> 'PENDING'
      GROUP BY 1
      ORDER BY 1
    `,
  },

  request_lead_time: {
    description: 'How far ahead clients book.',
    dimension: 'Lead time',
    sql: () => Prisma.sql`
      SELECT CASE
               WHEN "startAt" - "createdAt" < interval '1 day'   THEN '1. same day'
               WHEN "startAt" - "createdAt" < interval '3 days'  THEN '2. 1-3d'
               WHEN "startAt" - "createdAt" < interval '7 days'  THEN '3. 3-7d'
               WHEN "startAt" - "createdAt" < interval '30 days' THEN '4. 1-4wk'
               ELSE '5. over a month'
             END AS key,
             count(*) AS count
      FROM "booking_requests"
      GROUP BY 1
      ORDER BY 1
    `,
  },

  appointments_by_status_month: {
    description:
      'Appointments per month, by status. Covers coach-created appointments as well as confirmed self-bookings, so it is the delivery picture rather than the demand picture.',
    dimension: 'Month and status',
    sql: () => Prisma.sql`
      SELECT to_char(date_trunc('month', "startAt"), 'YYYY-MM') || ' ' || "status"::text AS key,
             count(*) AS count
      FROM "coach_appointments"
      GROUP BY 1
      ORDER BY 1
    `,
  },

  appointment_outcomes: {
    description: 'Appointments by status over all time -- completion against cancellation.',
    dimension: 'Status',
    sql: () => Prisma.sql`
      SELECT "status"::text AS key, count(*) AS count
      FROM "coach_appointments"
      GROUP BY 1
      ORDER BY 1
    `,
  },

  appointment_origin: {
    description:
      'Appointments by where they came from: a client self-booking, or the coach entering it herself.',
    dimension: 'Origin',
    sql: () => Prisma.sql`
      SELECT CASE WHEN r."id" IS NULL THEN 'Coach-created' ELSE 'Client self-booking' END AS key,
             count(*) AS count
      FROM "coach_appointments" a
      LEFT JOIN "booking_requests" r ON r."appointmentId" = a."id"
      GROUP BY 1
      ORDER BY 1
    `,
  },
}

export function listBookingQueries(): string[] {
  return Object.keys(REGISTRY).sort()
}

export function describeBookingQuery(name: string): { description: string; dimension: string } {
  const entry = REGISTRY[name]
  if (!entry) throw new Error(`Unknown bookings query: ${name}`)
  return { description: entry.description, dimension: entry.dimension }
}

export async function runBookingQuery(name: string): Promise<BookingQueryResult> {
  const entry = REGISTRY[name]
  if (!entry) {
    throw new Error(
      `Unknown bookings query: ${name}. Queries are a fixed reviewed set; add one to the registry rather than passing SQL.`
    )
  }

  const rows = await prisma.$queryRaw<RawBucket[]>(entry.sql())

  const buckets = suppressSmallCells(
    rows
      // A null grouping key means a null date, enum or join; it carries no
      // information and would render as "null" in a report.
      .filter((row) => row.key !== null)
      .map((row) => ({ key: String(row.key).trim(), count: Number(row.count) }))
  )

  return {
    query: name,
    description: entry.description,
    dimension: entry.dimension,
    buckets,
    suppression: suppressionSummary(buckets),
  }
}

/** Every panel on the admin page, run together. */
export async function runAllBookingQueries(): Promise<BookingQueryResult[]> {
  return Promise.all(listBookingQueries().map((name) => runBookingQuery(name)))
}

/**
 * A rate derived from two buckets of one suppressed result.
 *
 * Returns null -- not zero, and not a number -- when either bucket was
 * withheld. This is the whole point: a confirmation rate computed over a
 * suppressed numerator and a visible denominator hands back exactly the count
 * suppression just withheld. Null renders as "withheld", which is a different
 * and honest answer to "0%".
 */
export function rateFrom(
  result: BookingQueryResult,
  numeratorKeys: readonly string[],
  denominatorKeys: readonly string[]
): number | null {
  let numerator = 0
  let denominator = 0

  for (const key of numeratorKeys) {
    const bucket = result.buckets.find((b) => b.key === key)
    if (!bucket || bucket.suppressed || bucket.count === null) return null
    numerator += bucket.count
  }

  for (const key of denominatorKeys) {
    const bucket = result.buckets.find((b) => b.key === key)
    // A denominator key that is absent contributes nothing; a key that is
    // present but withheld makes the whole rate unreportable.
    if (!bucket) continue
    if (bucket.suppressed || bucket.count === null) return null
    denominator += bucket.count
  }

  if (denominator === 0) return null
  return numerator / denominator
}

/** The headline rates, each null when its inputs were withheld. */
export interface BookingRates {
  confirmation: number | null
  decline: number | null
  withdrawal: number | null
  completion: number | null
}

export function deriveRates(results: BookingQueryResult[]): BookingRates {
  const outcomes = results.find((r) => r.query === 'request_outcomes')
  const appointments = results.find((r) => r.query === 'appointment_outcomes')
  const ALL_REQUEST = ['PENDING', 'CONFIRMED', 'DECLINED', 'WITHDRAWN'] as const
  const ALL_APPOINTMENT = ['SCHEDULED', 'CANCELLED', 'COMPLETED'] as const

  return {
    confirmation: outcomes ? rateFrom(outcomes, ['CONFIRMED'], ALL_REQUEST) : null,
    decline: outcomes ? rateFrom(outcomes, ['DECLINED'], ALL_REQUEST) : null,
    withdrawal: outcomes ? rateFrom(outcomes, ['WITHDRAWN'], ALL_REQUEST) : null,
    completion: appointments ? rateFrom(appointments, ['COMPLETED'], ALL_APPOINTMENT) : null,
  }
}
