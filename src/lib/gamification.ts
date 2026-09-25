// Gamification scaffold (Band B).
// Small, self-contained: awards XP, updates streaks, and grants badges by slug.
// Called fire-and-forget from other services — a failure here must never break the caller.

import { prisma } from '@/lib/prisma'
import { withRls } from '@/lib/rls'

const XP = {
  chat_exchange: 5,
  plan_day_complete: 20,
  journal_entry: 10,
  community_post: 8,
  first_time_bonus: 50,
} as const

type Reason = keyof typeof XP | 'badge_awarded' | 'custom'

// Seed badges lazily on first award, so no separate migration/seed is required.
// (If you later prefer a proper seed, extract this to prisma/seed-badges.ts.)
const KNOWN_BADGES: Array<{ slug: string; name: string; description: string; icon: string; xpValue: number }> = [
  { slug: 'first_message',        name: 'First step',           description: 'You reached out. That was the hardest part.',            icon: '💌', xpValue: 25 },
  { slug: 'first_plan_day',       name: 'Day one, standing',    description: 'You completed the first day of a restoration plan.',     icon: '🌱', xpValue: 50 },
  { slug: 'seven_day_complete',   name: 'A week of standing',   description: 'You finished a full 7-Day Restoration Plan.',            icon: '🕊️', xpValue: 200 },
  { slug: 'first_journal',        name: 'You put it in words',  description: 'You wrote your first private journal entry.',            icon: '📓', xpValue: 25 },
  { slug: 'seven_day_streak',     name: 'Seven-day streak',     description: 'Seven consecutive days of showing up.',                  icon: '🔥', xpValue: 100 },
  { slug: 'thirty_day_streak',    name: 'Thirty-day streak',    description: 'A month of returning to the well.',                      icon: '🏔️', xpValue: 500 },
]

async function ensureBadge(slug: string) {
  const seed = KNOWN_BADGES.find((b) => b.slug === slug)
  if (!seed) return null
  return prisma.badge.upsert({
    where: { slug },
    update: {},
    create: seed,
  })
}

export async function awardXP(userId: string, reason: Reason, refId?: string, custom?: number): Promise<void> {
  try {
    const amount = reason === 'custom' && custom ? custom : reason === 'badge_awarded' ? (custom ?? 0) : XP[reason as keyof typeof XP] ?? 0
    if (amount <= 0) return
    await prisma.xPEvent.create({ data: { userId, amount, reason, refId } })
  } catch (err) {
    console.error('[gamification.awardXP]', err)
  }
}

export async function grantBadge(userId: string, slug: string): Promise<void> {
  try {
    const badge = await ensureBadge(slug)
    if (!badge) return
    const existing = await prisma.userBadge.findUnique({
      where: { userId_badgeId: { userId, badgeId: badge.id } },
    })
    if (existing) return
    await prisma.userBadge.create({ data: { userId, badgeId: badge.id } })
    if (badge.xpValue > 0) await awardXP(userId, 'badge_awarded', badge.id, badge.xpValue)
  } catch (err) {
    console.error('[gamification.grantBadge]', err)
  }
}

/**
 * Touch the user's streak. Increments if this call is on a new consecutive day,
 * resets to 1 if the streak broke, and no-ops if already touched today.
 */
export async function touchStreak(userId: string): Promise<void> {
  try {
    const today = startOfUTCDay(new Date())
    // streaks is a Phase-1 RLS table (Slice 7); this always touches the
    // caller's own streak, so it reads/writes through the restricted app
    // role. Role doesn't affect streaks' owner-only policy, so 'MEMBER' is
    // used rather than threading the caller's real role through every one
    // of this fire-and-forget function's many call sites.
    const streak = await withRls(userId, 'MEMBER', (tx) => tx.streak.findUnique({ where: { userId } }))

    if (!streak) {
      await withRls(userId, 'MEMBER', (tx) =>
        tx.streak.create({
          data: { userId, currentDays: 1, longestDays: 1, lastActionOn: today },
        })
      )
      return
    }

    if (streak.lastActionOn) {
      const last = startOfUTCDay(streak.lastActionOn)
      const diffDays = Math.round((today.getTime() - last.getTime()) / (1000 * 60 * 60 * 24))
      if (diffDays === 0) return // already counted today
      const next = diffDays === 1 ? streak.currentDays + 1 : 1
      await withRls(userId, 'MEMBER', (tx) =>
        tx.streak.update({
          where: { userId },
          data: {
            currentDays: next,
            longestDays: Math.max(next, streak.longestDays),
            lastActionOn: today,
          },
        })
      )
      // Streak-milestone badges
      if (next === 7) await grantBadge(userId, 'seven_day_streak')
      if (next === 30) await grantBadge(userId, 'thirty_day_streak')
      return
    }

    await withRls(userId, 'MEMBER', (tx) =>
      tx.streak.update({
        where: { userId },
        data: { currentDays: 1, longestDays: Math.max(1, streak.longestDays), lastActionOn: today },
      })
    )
  } catch (err) {
    console.error('[gamification.touchStreak]', err)
  }
}

function startOfUTCDay(d: Date): Date {
  const x = new Date(d)
  x.setUTCHours(0, 0, 0, 0)
  return x
}

// Convenience: called from hot paths. Never throws.
export async function recordChatExchange(userId: string): Promise<void> {
  await Promise.all([awardXP(userId, 'chat_exchange'), touchStreak(userId)])
  // First-message badge (safe: badge grant is idempotent)
  await grantBadge(userId, 'first_message')
}

export async function recordPlanDayComplete(userId: string, dayId: string, isFirstDay: boolean, isFinalDay: boolean): Promise<void> {
  await Promise.all([awardXP(userId, 'plan_day_complete', dayId), touchStreak(userId)])
  if (isFirstDay) await grantBadge(userId, 'first_plan_day')
  if (isFinalDay) await grantBadge(userId, 'seven_day_complete')
}
