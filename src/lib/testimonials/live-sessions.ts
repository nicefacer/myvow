import { prisma } from '@/lib/prisma'
import { notify } from '@/lib/notifications/notify'
import { isBlockedEither } from '@/lib/social/block'
import type { TestimonialLiveSession } from '@prisma/client'

/**
 * Live testimonial session lifecycle (Slice 18b). Every function is host-gated
 * and fails closed: a caller who is not the session's host (or a session that
 * does not exist) gets `not_found`, indistinguishable from "no such thing" so
 * ids cannot be probed. Mirrors src/lib/prayer/sessions.ts.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
export type SessionResult =
  | { ok: true; session: TestimonialLiveSession }
  | { ok: false; reason: 'not_found' | 'bad_state' }

const NOT_FOUND: SessionResult = { ok: false, reason: 'not_found' }

export async function scheduleSession(
  hostUserId: string,
  input: {
    coachProfileId?: string | null
    title?: string | null
    scheduledAt?: Date | null
    recordRequested?: boolean
  }
): Promise<SessionResult> {
  const coachProfileId = input.coachProfileId ?? null
  if (coachProfileId) {
    // The host must own the coach profile the session is published under.
    const owned = await prisma.coachProfile.findFirst({
      where: { id: coachProfileId, userId: hostUserId },
      select: { id: true },
    })
    if (!owned) return NOT_FOUND
  }
  const session = await prisma.testimonialLiveSession.create({
    data: {
      hostUserId,
      coachProfileId,
      title: input.title ?? null,
      scheduledAt: input.scheduledAt ?? null,
      recordRequested: input.recordRequested ?? false,
    },
  })
  return { ok: true, session }
}

/** Loads the session only when `hostUserId` is its host. */
async function hostSession(sessionId: string, hostUserId: string) {
  const session = await prisma.testimonialLiveSession.findUnique({ where: { id: sessionId } })
  if (!session || session.hostUserId !== hostUserId) return null
  return session
}

export async function startSession(sessionId: string, hostUserId: string): Promise<SessionResult> {
  const existing = await hostSession(sessionId, hostUserId)
  if (!existing) return NOT_FOUND
  if (existing.status !== 'SCHEDULED') return { ok: false, reason: 'bad_state' }
  // Conditional update so two concurrent starts cannot both succeed.
  const { count } = await prisma.testimonialLiveSession.updateMany({
    where: { id: sessionId, hostUserId, status: 'SCHEDULED' },
    data: { status: 'LIVE', startedAt: new Date() },
  })
  if (count === 0) return { ok: false, reason: 'bad_state' }
  const session = await prisma.testimonialLiveSession.findUniqueOrThrow({ where: { id: sessionId } })
  return { ok: true, session }
}

export async function endSession(sessionId: string, hostUserId: string): Promise<SessionResult> {
  const existing = await hostSession(sessionId, hostUserId)
  if (!existing) return NOT_FOUND
  if (existing.status !== 'LIVE') return { ok: false, reason: 'bad_state' }
  const { count } = await prisma.testimonialLiveSession.updateMany({
    where: { id: sessionId, hostUserId, status: 'LIVE' },
    data: { status: 'ENDED', endedAt: new Date() },
  })
  if (count === 0) return { ok: false, reason: 'bad_state' }
  const session = await prisma.testimonialLiveSession.findUniqueOrThrow({ where: { id: sessionId } })
  return { ok: true, session }
}

/**
 * Invites one of the host's FRIENDS (a mutual Follow, neither user blocking
 * the other) to watch. Any failed check is a silent no-op `{ ok: false }` with
 * no row written, so the caller learns nothing about the target.
 */
export async function inviteFriend(
  sessionId: string,
  hostUserId: string,
  targetUserId: string
): Promise<{ ok: boolean }> {
  if (!targetUserId || targetUserId === hostUserId) return { ok: false }
  if (!(await hostSession(sessionId, hostUserId))) return { ok: false }

  const [outbound, inbound] = await Promise.all([
    prisma.follow.findFirst({
      where: { followerId: hostUserId, followingId: targetUserId },
      select: { id: true },
    }),
    prisma.follow.findFirst({
      where: { followerId: targetUserId, followingId: hostUserId },
      select: { id: true },
    }),
  ])
  if (!outbound || !inbound) return { ok: false }
  if (await isBlockedEither(hostUserId, targetUserId)) return { ok: false }

  // Same eligibility as listInvitableFriends(): no deactivated/deleted users.
  const target = await prisma.user.findFirst({
    where: { id: targetUserId, isActive: true, deletedAt: null },
    select: { id: true },
  })
  if (!target) return { ok: false }

  // Create (not upsert) so we know whether the invite is NEW: a repeat invite
  // is a quiet no-op success and must not re-notify the friend.
  try {
    await prisma.testimonialSessionInvite.create({ data: { sessionId, userId: targetUserId } })
  } catch (err) {
    if ((err as { code?: string })?.code === 'P2002') return { ok: true }
    throw err
  }

  // Best-effort: a notifier failure never fails the invite.
  try {
    await notify({
      userId: targetUserId,
      category: 'group',
      title: 'You are invited to watch a testimony',
      message: 'A friend invited you to watch a live testimony. Open your testimonials to join when it starts.',
      link: '/client/dashboard/testimonials',
    })
  } catch {
    console.warn('[testimonials] invite notification failed')
  }
  return { ok: true }
}

/**
 * The caller's FRIENDS who can be invited: users the caller follows AND who
 * follow the caller back, with no block in either direction. Exactly the set
 * inviteFriend() accepts, so every person offered here can really be invited.
 * Public displayName only (never legal name, email or other PII).
 */
export async function listInvitableFriends(userId: string): Promise<{ id: string; displayName: string }[]> {
  const [outgoing, incoming] = await Promise.all([
    prisma.follow.findMany({ where: { followerId: userId }, select: { followingId: true } }),
    prisma.follow.findMany({ where: { followingId: userId }, select: { followerId: true } }),
  ])
  const followedBack = new Set(incoming.map((f) => f.followerId))
  const mutualIds = outgoing.map((f) => f.followingId).filter((id) => followedBack.has(id))
  if (mutualIds.length === 0) return []

  const blocks = await prisma.block.findMany({
    where: {
      OR: [
        { blockerId: userId, blockedId: { in: mutualIds } },
        { blockedId: userId, blockerId: { in: mutualIds } },
      ],
    },
    select: { blockerId: true, blockedId: true },
  })
  const blocked = new Set(blocks.map((b) => (b.blockerId === userId ? b.blockedId : b.blockerId)))

  const users = await prisma.user.findMany({
    where: { id: { in: mutualIds.filter((id) => !blocked.has(id)) }, isActive: true, deletedAt: null },
    orderBy: { displayName: 'asc' },
    take: 200,
    select: { id: true, displayName: true },
  })
  return users.map((u) => ({ id: u.id, displayName: u.displayName?.trim() || 'A MyVow member' }))
}

/** True for the session's host or any user holding an invite to it. */
export async function canWatch(sessionId: string, userId: string): Promise<boolean> {
  const session = await prisma.testimonialLiveSession.findUnique({
    where: { id: sessionId },
    select: { hostUserId: true },
  })
  if (!session) return false
  if (session.hostUserId === userId) return true
  const invite = await prisma.testimonialSessionInvite.findUnique({
    where: { sessionId_userId: { sessionId, userId } },
    select: { id: true },
  })
  return !!invite
}
