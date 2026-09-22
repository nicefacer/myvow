/**
 * Enforcing a church's member-seat limit.
 *
 * Church.maxMemberLicenses caps how many members a congregation may have, and
 * until now nothing read it: a church on a 50-seat plan could enrol any number.
 * This is where the cap is counted and enforced.
 *
 * What consumes a seat: an ACTIVE membership. An outstanding INVITED row does
 * not consume one yet, but it is "reserved" -- it will the moment it is
 * accepted -- so issuing a new invitation is checked against active + invited,
 * to avoid promising a seat that will not exist. The authoritative guard is at
 * ACCEPTANCE (acceptWithinSeatLimit), inside a transaction, because that is the
 * instant a seat is actually taken and the only point where two people racing
 * for the last seat must be resolved to one.
 *
 * A church only ever sees its own totals here, never who holds a seat -- the
 * same aggregate-only boundary the dashboard keeps.
 */
import { prisma } from '@/lib/prisma'
import type { Prisma, PrismaClient } from '@prisma/client'

type Db = PrismaClient | Prisma.TransactionClient

export interface SeatUsage {
  /** Church.maxMemberLicenses. */
  limit: number
  /** ACTIVE memberships -- seats actually consumed. */
  active: number
  /** INVITED memberships -- seats reserved, not yet consumed. */
  invited: number
  /** Seats left before the cap is reached (never negative). */
  remaining: number
  /** Whether a new person can be invited without over-promising. */
  canInvite: boolean
}

/**
 * The seat position of one church.
 *
 * `remaining` counts only against ACTIVE, so it answers "can another member
 * accept". `canInvite` counts active + invited, so it answers "can I hand out
 * another invitation" -- a stricter test, on purpose, so a church cannot mint
 * fifty invitations for ten free seats.
 */
export async function seatUsage(churchId: string, db: Db = prisma): Promise<SeatUsage> {
  const [church, active, invited] = await Promise.all([
    db.church.findUnique({ where: { id: churchId }, select: { maxMemberLicenses: true } }),
    db.churchMembership.count({ where: { churchId, status: 'ACTIVE' } }),
    db.churchMembership.count({ where: { churchId, status: 'INVITED' } }),
  ])
  const limit = church?.maxMemberLicenses ?? 0
  return {
    limit,
    active,
    invited,
    remaining: Math.max(0, limit - active),
    canInvite: active + invited < limit,
  }
}

export type InviteSeatCheck =
  | { ok: true }
  | { ok: false; usage: SeatUsage }

/**
 * Whether a new invitation may be issued to `userId` for `churchId`.
 *
 * A person who already holds a row for this church (INVITED or ACTIVE) is
 * re-invited without consuming an additional seat -- their slot already exists.
 * Only a genuinely new seat (no row, or a REMOVED one being brought back) is
 * checked against the cap.
 *
 * Run inside the same transaction as the write it guards, so the count it reads
 * is the count the write commits against.
 */
export async function checkInviteSeat(
  churchId: string,
  userId: string,
  db: Db = prisma
): Promise<InviteSeatCheck> {
  const existing = await db.churchMembership.findUnique({
    where: { churchId_userId: { churchId, userId } },
    select: { status: true },
  })
  // Already holds or reserves a seat -- re-inviting does not need a free one.
  if (existing && (existing.status === 'ACTIVE' || existing.status === 'INVITED')) {
    return { ok: true }
  }
  const usage = await seatUsage(churchId, db)
  return usage.canInvite ? { ok: true } : { ok: false, usage }
}

export type AcceptSeatResult =
  | { ok: true; churchId: string }
  | { ok: false; reason: 'invalid' | 'seat_limit'; usage?: SeatUsage }

/**
 * Accepts an invitation only if a seat is genuinely free, atomically.
 *
 * The count and the status change happen in one transaction, so two people
 * accepting the last seat at the same time cannot both succeed: the second
 * sees the first's ACTIVE row and is refused. The membership must still be a
 * valid, INVITED row addressed to this user; anything else is 'invalid', kept
 * indistinguishable so a forwarded token reveals nothing.
 */
export async function acceptWithinSeatLimit(
  token: string,
  userId: string
): Promise<AcceptSeatResult> {
  return prisma.$transaction(async (tx) => {
    const membership = await tx.churchMembership.findUnique({
      where: { inviteToken: token },
      select: { id: true, userId: true, churchId: true, status: true },
    })
    if (!membership || membership.status !== 'INVITED' || membership.userId !== userId) {
      return { ok: false, reason: 'invalid' as const }
    }

    // Lock the church row for the rest of the transaction. A plain
    // count-then-write is not atomic under Read Committed: two people accepting
    // the last seat both read active = limit - 1 and both write ACTIVE. Holding
    // this lock serialises accepts for THIS church, so the second waits, then
    // re-counts and sees the first's seat taken. Scoped to one church, so it
    // never blocks another congregation.
    await tx.$executeRawUnsafe('SELECT 1 FROM churches WHERE id = $1::uuid FOR UPDATE', membership.churchId)

    const usage = await seatUsage(membership.churchId, tx)
    if (usage.remaining <= 0) {
      return { ok: false, reason: 'seat_limit' as const, usage }
    }

    await tx.churchMembership.update({
      where: { id: membership.id },
      data: { status: 'ACTIVE', acceptedAt: new Date(), inviteToken: null },
    })
    return { ok: true, churchId: membership.churchId }
  })
}
