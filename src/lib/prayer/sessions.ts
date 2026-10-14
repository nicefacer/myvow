import { prisma } from '@/lib/prisma'
import type { PrayerCircleSession } from '@prisma/client'

/**
 * Prayer-circle live session lifecycle. Every function is leader-gated and
 * fails closed: a caller who is not the circle's leader (or a session/circle
 * that does not exist, or a session that is not in the circle named) gets
 * `not_found`, indistinguishable from "no such thing" so ids cannot be probed.
 */
export type SessionResult =
  | { ok: true; session: PrayerCircleSession }
  | { ok: false; reason: 'not_found' | 'bad_state' }

const NOT_FOUND: SessionResult = { ok: false, reason: 'not_found' }

async function isLeader(circleId: string, userId: string): Promise<boolean> {
  const circle = await prisma.prayerCircle.findFirst({
    where: { id: circleId, leaderUserId: userId },
    select: { id: true },
  })
  return !!circle
}

export async function scheduleSession(
  circleId: string,
  leaderId: string,
  scheduledAt: Date,
  opts: { recordRequested?: boolean } = {}
): Promise<SessionResult> {
  if (!(await isLeader(circleId, leaderId))) return NOT_FOUND
  const session = await prisma.prayerCircleSession.create({
    data: { circleId, scheduledAt, recordRequested: opts.recordRequested === true },
  })
  return { ok: true, session }
}

/** Loads the session only when `leaderId` leads the circle that owns it. */
async function leaderSession(sessionId: string, leaderId: string, circleId?: string) {
  const session = await prisma.prayerCircleSession.findUnique({
    where: { id: sessionId },
    include: { circle: { select: { leaderUserId: true } } },
  })
  if (!session || session.circle.leaderUserId !== leaderId) return null
  if (circleId && session.circleId !== circleId) return null
  return session
}

export async function startSession(
  sessionId: string,
  leaderId: string,
  circleId?: string
): Promise<SessionResult> {
  const existing = await leaderSession(sessionId, leaderId, circleId)
  if (!existing) return NOT_FOUND
  if (existing.status !== 'SCHEDULED') return { ok: false, reason: 'bad_state' }
  // Conditional update so two concurrent starts cannot both succeed.
  const { count } = await prisma.prayerCircleSession.updateMany({
    where: { id: sessionId, status: 'SCHEDULED' },
    data: { status: 'LIVE', startedAt: new Date() },
  })
  if (count === 0) return { ok: false, reason: 'bad_state' }
  const session = await prisma.prayerCircleSession.findUniqueOrThrow({ where: { id: sessionId } })
  return { ok: true, session }
}

export async function endSession(
  sessionId: string,
  leaderId: string,
  circleId?: string
): Promise<SessionResult> {
  const existing = await leaderSession(sessionId, leaderId, circleId)
  if (!existing) return NOT_FOUND
  if (existing.status !== 'LIVE') return { ok: false, reason: 'bad_state' }
  const { count } = await prisma.prayerCircleSession.updateMany({
    where: { id: sessionId, status: 'LIVE' },
    data: { status: 'ENDED', endedAt: new Date() },
  })
  if (count === 0) return { ok: false, reason: 'bad_state' }
  const session = await prisma.prayerCircleSession.findUniqueOrThrow({ where: { id: sessionId } })
  return { ok: true, session }
}
