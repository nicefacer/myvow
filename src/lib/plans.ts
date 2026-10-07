/**
 * The single source of truth for plan-gating.
 *
 * Every feature that varies by plan reads through `canAccess` /
 * `requireFeature` here rather than hard-coding a tier check. The matrix below
 * is the owner-confirmed 2026-09-24 plan-gating matrix from
 * docs/superpowers/specs/2026-09-24-roadmap-and-handoff.md -- change the
 * matrix, not the call sites.
 *
 * Safety (SOS / crisis triage / coach handoff) is deliberately NOT a `Feature`
 * here. It is never gated, on any plan, and code that enforces it should not
 * be able to reach for a plan check by mistake -- there is nothing to import.
 *
 * Commerce, blog, events, friends and testimonials are all-plans features
 * too, but they ARE included in the union (mapped to FREE) so every gated
 * surface can go through the same `canAccess` call rather than some features
 * being checked and others assumed. `community_groups` is the exception --
 * Slice 15a gates group-leader applications to STANDER+ (2026-09-29).
 */
import { prisma } from '@/lib/prisma'

export type Plan = 'FREE' | 'STANDER' | 'MIRACLE'

export type Feature =
  // ChatRestore volume tiers (safety/triage itself is never gated -- see above)
  | 'chat.unlimited'
  // Learning Path + gamified quizzes & homework -- Stander and up
  | 'learning_path'
  // Miracle-only
  | 'prayer_fasting_ai'
  | 'couples_link'
  | 'retreats'
  | 'prayer_circles'
  // Support: everyone gets tickets/email/AI agent; live chat + priority are paid
  | 'support.livechat'
  // All-plans features, included for a single consistent API (see file header)
  | 'community'
  | 'checkins'
  | 'shop'
  | 'blog'
  | 'events'
  | 'friends'
  | 'community_groups'
  | 'testimonials'
  // Slice 17: AI blog writer + image generation -- Stander and up
  | 'ai_content'

export const PLAN_RANK: Record<Plan, number> = {
  FREE: 0,
  STANDER: 1,
  MIRACLE: 2,
}

/** The minimum plan required for each feature, straight off the matrix. */
export const FEATURE_MIN_PLAN: Record<Feature, Plan> = {
  'chat.unlimited': 'MIRACLE',
  learning_path: 'STANDER',
  prayer_fasting_ai: 'MIRACLE',
  couples_link: 'MIRACLE',
  retreats: 'MIRACLE',
  prayer_circles: 'MIRACLE',
  'support.livechat': 'STANDER',
  community: 'FREE',
  checkins: 'FREE',
  shop: 'FREE',
  blog: 'FREE',
  events: 'FREE',
  friends: 'FREE',
  community_groups: 'STANDER',
  testimonials: 'FREE',
  ai_content: 'STANDER',
}

/** Plan display metadata, shared by PlanBadge and the Upgrade page. */
export const PLAN_LABEL: Record<Plan, string> = {
  FREE: 'Free',
  STANDER: 'Covenant Stander',
  MIRACLE: 'Miracle Mirror',
}

/** Whether `plan` meets the minimum plan required for `feature`. */
export function canAccess(plan: Plan, feature: Feature): boolean {
  return PLAN_RANK[plan] >= PLAN_RANK[FEATURE_MIN_PLAN[feature]]
}

/**
 * Resolves a plan from a subscription row: the higher of the billed plan
 * (tier/status, with the ACTIVE/PAST_DUE grace rule) and the affiliate-reward
 * comp plan (compUntil). Pure and DB-free on purpose, so the grace/GUEST/comp
 * logic is unit-testable without a database -- `getUserPlan` below is the
 * only thing that touches Prisma.
 */
export function resolvePlan(
  subscription:
    | { tier: string; status: string; compUntil?: Date | string | null }
    | null
    | undefined
): Plan {
  const billed = resolveBilledPlan(subscription)
  const comp = resolveCompPlan(subscription?.compUntil)
  return PLAN_RANK[comp] > PLAN_RANK[billed] ? comp : billed
}

/**
 * The plan implied by Stripe billing state alone: ACTIVE or PAST_DUE (grace
 * period on a failed renewal) keeps the paid tier; CANCELED, any other
 * status, or no row at all falls back to FREE.
 */
function resolveBilledPlan(
  subscription: { tier: string; status: string } | null | undefined
): Plan {
  if (!subscription) return 'FREE'
  if (subscription.status !== 'ACTIVE' && subscription.status !== 'PAST_DUE') return 'FREE'
  if (subscription.tier === 'STANDER' || subscription.tier === 'MIRACLE') {
    return subscription.tier
  }
  return 'FREE'
}

/**
 * Slice 5 Friends affiliate reward (owner-confirmed 2026-09-25): 10 paid
 * referrals earns the referrer 1 month free of Covenant Stander, granted as a
 * `compUntil` timestamp on CovenantSubscription (see
 * src/lib/referral-rewards.ts) rather than a real Stripe subscription.
 *
 * This floor is computed independently of `tier`/`status` on purpose: the
 * Stripe webhook downgrade path (downgradeAiSubscriptionToFree in
 * src/lib/ai-subscription.ts) only ever writes tier/status, so it can never
 * observe or clobber compUntil, and a referrer who already has an equal or
 * higher paid tier from real billing simply keeps it -- `resolvePlan` above
 * takes the higher of the two, which is the "stack as credit, never
 * downgrade" rule the reward promises. Once compUntil passes, this floor
 * lapses on its own on the next read; no expiry job is needed.
 */
function resolveCompPlan(compUntil: Date | string | null | undefined): Plan {
  if (!compUntil) return 'FREE'
  const until = compUntil instanceof Date ? compUntil : new Date(compUntil)
  return until.getTime() > Date.now() ? 'STANDER' : 'FREE'
}

/**
 * A user's current plan. GUEST/unauthenticated callers and anyone without a
 * subscription row resolve to FREE -- there is no separate GUEST plan in the
 * gating engine, only in the caller's own auth state.
 */
export async function getUserPlan(userId: string | null | undefined): Promise<Plan> {
  if (!userId) return 'FREE'
  const subscription = await prisma.covenantSubscription.findUnique({
    where: { userId },
    select: { tier: true, status: true, compUntil: true },
  })
  return resolvePlan(subscription)
}

export type FeatureGateResult =
  | { ok: true }
  | { ok: false; status: 402; plan: Plan; requiredPlan: Plan; feature: Feature; message: string }

/**
 * Server guard for API routes, mirroring the shape of
 * `requireContactDetails` in src/lib/contact-details-guard.ts: returns a
 * plain result object the caller turns into a NextResponse, or `{ ok: true }`
 * to proceed. Kept framework-agnostic (no NextResponse import) so it can be
 * used from route handlers and server actions alike.
 */
export async function requireFeature(
  userId: string | null | undefined,
  feature: Feature
): Promise<FeatureGateResult> {
  const plan = await getUserPlan(userId)
  if (canAccess(plan, feature)) return { ok: true }
  const requiredPlan = FEATURE_MIN_PLAN[feature]
  return {
    ok: false,
    status: 402,
    plan,
    requiredPlan,
    feature,
    message: `This feature needs the ${PLAN_LABEL[requiredPlan]} plan. You're on ${PLAN_LABEL[plan]}.`,
  }
}
