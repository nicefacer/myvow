/**
 * ChatRestore's rolling 3-hour message volume, per the owner-confirmed
 * 2026-09-24 production values (docs/superpowers/specs/
 * 2026-09-24-slice-3-chatrestore-restoration.md). These are shipped values,
 * not placeholders -- do not soften them without another owner sign-off.
 *
 * The window is ROLLING (sliding), not a fixed reset-from-first-message: a
 * user who sends 12 messages on FREE at 9:00am is capped until the oldest of
 * those ages out of the trailing 3 hours, at which point they regain exactly
 * one slot -- not a bulk reset at a fixed clock time.
 *
 * Enforcement counts rows in ChatUsageEvent (schema.prisma) rather than
 * CovenantSubscription.messageCount/lastResetDate, which is a fixed window
 * and cannot express this. Only a NON-safety, counted turn writes a row here
 * -- SOS, human-escalation and coach-handoff messages are never recorded and
 * never blocked; the caller (the chat route) decides exemption before
 * calling checkChatVolume/recordChatUsage at all.
 */
import { prisma } from '@/lib/prisma'
import type { Plan } from '@/lib/plans'
import { PLAN_MESSAGE_CAP, ROLLING_WINDOW_MS } from '@/lib/chatrestore/caps'

// The caps live in caps.ts (no database import) so pricing cards can quote
// them; re-exported here for every existing caller. null means "no
// user-facing cap" (MIRACLE) -- see the fair-use guard below.
export { PLAN_MESSAGE_CAP, ROLLING_WINDOW_MS }

/**
 * MIRACLE has no user-facing limit, but a technical guard against scripted
 * abuse: a hard ceiling far above any real conversational pace, and a
 * minimum spacing between messages. Neither is ever surfaced as "your plan's
 * limit" -- the copy for this path says something has gone wrong, not that
 * they have hit a wall on their unlimited plan.
 */
export const MIRACLE_FAIR_USE_CAP = 600
export const MIRACLE_MIN_SPACING_MS = 1000

export type VolumeCheckResult =
  | { ok: true }
  | {
      ok: false
      /** When the oldest message in the current window ages out and a slot frees up. */
      resetAt: Date
      cap: number
      plan: Plan
      /** True only for the MIRACLE fair-use guard, never a real "you're on Free" limit. */
      fairUseGuard: boolean
    }

/** Writes one usage event. Call only for a turn that counts against the cap. */
export async function recordChatUsage(userId: string): Promise<void> {
  await prisma.chatUsageEvent.create({ data: { userId } })
}

/**
 * Whether this user may send another (non-exempt) message right now, and if
 * not, when they may again. Pure read -- callers decide separately whether to
 * record the turn once it goes through.
 */
export async function checkChatVolume(userId: string, plan: Plan): Promise<VolumeCheckResult> {
  const windowStart = new Date(Date.now() - ROLLING_WINDOW_MS)

  if (plan === 'MIRACLE') {
    const last = await prisma.chatUsageEvent.findFirst({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    })
    if (last && Date.now() - last.createdAt.getTime() < MIRACLE_MIN_SPACING_MS) {
      return {
        ok: false,
        resetAt: new Date(last.createdAt.getTime() + MIRACLE_MIN_SPACING_MS),
        cap: MIRACLE_FAIR_USE_CAP,
        plan,
        fairUseGuard: true,
      }
    }

    const count = await prisma.chatUsageEvent.count({ where: { userId, createdAt: { gte: windowStart } } })
    if (count >= MIRACLE_FAIR_USE_CAP) {
      const oldest = await prisma.chatUsageEvent.findFirst({
        where: { userId, createdAt: { gte: windowStart } },
        orderBy: { createdAt: 'asc' },
        select: { createdAt: true },
      })
      const resetAt = oldest ? new Date(oldest.createdAt.getTime() + ROLLING_WINDOW_MS) : new Date()
      return { ok: false, resetAt, cap: MIRACLE_FAIR_USE_CAP, plan, fairUseGuard: true }
    }
    return { ok: true }
  }

  const cap = PLAN_MESSAGE_CAP[plan]
  if (cap === null) return { ok: true }

  const count = await prisma.chatUsageEvent.count({ where: { userId, createdAt: { gte: windowStart } } })
  if (count < cap) return { ok: true }

  const oldest = await prisma.chatUsageEvent.findFirst({
    where: { userId, createdAt: { gte: windowStart } },
    orderBy: { createdAt: 'asc' },
    select: { createdAt: true },
  })
  const resetAt = oldest ? new Date(oldest.createdAt.getTime() + ROLLING_WINDOW_MS) : new Date()
  return { ok: false, resetAt, cap, plan, fairUseGuard: false }
}
