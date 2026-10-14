/**
 * How fast a coach replies.
 *
 * Measured on the THREAD, because time-to-first-reply is a property of the
 * conversation rather than of any one message. Both timestamps are write-once:
 * a long thread must measure the first reply, not the most recent one.
 *
 * Reported as a MEDIAN, never a mean -- one holiday absence would otherwise
 * define a year of service -- and withheld entirely below a floor, because a
 * confident number drawn from one thread is worse than no number.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'

/** Threads needed before a median is worth showing anyone. */
export const RESPONSE_TIME_THREAD_FLOOR = 3

/** How many of a coach's most recent answered threads the median is drawn from. */
export const RESPONSE_TIME_SAMPLE_LIMIT = 200

/** The median of the samples in whole minutes, or null below the floor. Pure. */
export function medianMinutes(samples: number[]): number | null {
  if (samples.length < RESPONSE_TIME_THREAD_FLOOR) return null
  const sorted = [...samples].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  const value =
    sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid]
  return Math.round(value)
}

/**
 * Stamps the thread's first inbound message and the coach's first reply to it.
 *
 * Write-once by construction: each update is conditional on the column still
 * being null, so a second inbound message or a second reply changes nothing.
 * Takes a transaction client so it can run inside the same transaction as the
 * message write.
 */
export async function recordThreadTiming(
  tx: Prisma.TransactionClient,
  conversationId: string,
  senderIsCoach: boolean,
  at: Date
): Promise<void> {
  if (!senderIsCoach) {
    await tx.conversation.updateMany({
      where: { id: conversationId, firstInboundAt: null },
      data: { firstInboundAt: at },
    })
    return
  }
  // A reply only counts once something has been asked.
  await tx.conversation.updateMany({
    where: { id: conversationId, firstReplyAt: null, firstInboundAt: { not: null } },
    data: { firstReplyAt: at },
  })
}

/**
 * This coach's median time-to-first-reply in minutes, or null when she has too
 * few answered threads for the number to mean anything.
 */
export async function coachResponseMinutes(coachUserId: string): Promise<number | null> {
  const threads = await prisma.conversation.findMany({
    where: {
      // 1:1 enquiries only. A group conversation can be stamped too (the inbox
      // reply route exempts groups from its block check), and its latency is
      // not a buyer waiting on a coach, so it must not reach a PUBLIC median.
      groupId: null,
      participants: { some: { userId: coachUserId } },
      firstInboundAt: { not: null },
      firstReplyAt: { not: null },
    },
    // Recent behaviour, not all history, and a bounded read: this runs twice
    // per public storefront view (generateMetadata and the page both call
    // getCoachByHandle), so an unbounded scan would scale with a coach's
    // whole career on every visit.
    orderBy: { firstReplyAt: 'desc' },
    take: RESPONSE_TIME_SAMPLE_LIMIT,
    select: { firstInboundAt: true, firstReplyAt: true },
  })
  const samples = threads
    .map((t) => (t.firstReplyAt!.getTime() - t.firstInboundAt!.getTime()) / 60_000)
    .filter((m) => m >= 0)
  return medianMinutes(samples)
}
