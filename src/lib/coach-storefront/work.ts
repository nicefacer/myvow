/**
 * The storefront's work record: what the coach is doing now, and what she has
 * finished.
 *
 * The owner's Set-your-store brief asks the storefront to show "her current
 * works and what she have completed". That is the signal a buyer looks for
 * first on a freelancer page, and the repo already holds it -- confirmed
 * bookings and completed appointments -- with nothing reading it.
 *
 * PRIVACY. This renders on a PUBLIC page, so it returns COUNTS ONLY. Never a
 * client's name, never a session time, never a service a single client bought.
 * A storefront saying "in progress: Tuesday 2pm marriage counselling" tells a
 * visitor something about the client, not the coach, and the client never
 * agreed to appear on a shop window.
 *
 * Counts of her own work are the coach's own record, so no small-cell floor
 * applies here -- unlike the admin analytics, where a bucket of one is one
 * identifiable person's calendar.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'

export interface CoachWorkRecord {
  /** Confirmed, not yet finished: appointments still ahead of now. */
  inProgress: number
  /** Appointments marked COMPLETED. */
  completed: number
  /** Distinct clients across completed work. */
  clientsServed: number
}

export const EMPTY_WORK: CoachWorkRecord = { inProgress: 0, completed: 0, clientsServed: 0 }

/**
 * Reads the coach's work counts.
 *
 * Never throws: a storefront must render even when this query fails, and an
 * empty record renders as a hidden section rather than an error. A public page
 * that 500s because a count was unavailable is a worse outcome than a page
 * missing one panel.
 */
export async function readWorkRecord(coachUserId: string): Promise<CoachWorkRecord> {
  try {
    const now = new Date()
    const [inProgress, completed, clients] = await Promise.all([
      prisma.coachAppointment.count({
        where: { coachUserId, status: 'SCHEDULED', endAt: { gt: now } },
      }),
      prisma.coachAppointment.count({
        where: { coachUserId, status: 'COMPLETED' },
      }),
      // Distinct clients, counted over completed work only -- "served" is a
      // claim about finished engagements, not booked intentions. Coach-only
      // appointments have a null clientUserId and are excluded, so blocking
      // out her own admin time never inflates the number.
      prisma.coachAppointment.findMany({
        where: { coachUserId, status: 'COMPLETED', clientUserId: { not: null } },
        distinct: ['clientUserId'],
        select: { clientUserId: true },
      }),
    ])
    return { inProgress, completed, clientsServed: clients.length }
  } catch {
    console.warn('[coach-storefront] work record unavailable')
    return EMPTY_WORK
  }
}

/** True when there is nothing to show, so the section can render null. */
export function workRecordIsEmpty(record: CoachWorkRecord): boolean {
  return record.inProgress === 0 && record.completed === 0
}
