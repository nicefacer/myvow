import { prisma } from '@/lib/prisma'

/**
 * Who the assistant offers when someone asks for a human.
 *
 * The selection is randomised rather than ranked. A fixed leaderboard would
 * hand the whole marketplace to whoever reviewed well first and leave everyone
 * else invisible; randomising among the eligible keeps the rotation alive
 * while still letting rating and boost tilt the odds.
 */

export interface RecommendableCoach {
  id: string
  handle: string
  displayName: string
  title: string
  avatar: string | null
  specialties: string[]
  ratingAverage: number
  ratingCount: number
  /** The boost: a coach can pay to be seen before they have any reviews. */
  isFeatured: boolean
  isPublished: boolean
  acceptingClients: boolean
}

/** How many to offer when the caller does not say. */
export const DEFAULT_RECOMMENDATION_COUNT = 5

/**
 * Eligibility: published, taking clients, and either scored or boosted.
 *
 * The last clause is the marketplace rule -- a coach earns a place by being
 * rated or by boosting -- and the first two stop the assistant offering
 * someone who cannot actually be booked, which wastes the moment a person
 * finally asked for help.
 */
export function isRecommendable(coach: RecommendableCoach): boolean {
  if (!coach.isPublished) return false
  if (!coach.acceptingClients) return false
  return coach.ratingCount > 0 || coach.isFeatured
}

/**
 * Relative odds of being drawn. Never zero for an eligible coach, or they
 * would be frozen out of the rotation permanently.
 */
export function selectionWeight(coach: RecommendableCoach): number {
  const boost = coach.isFeatured ? 3 : 1
  // Rating shifts the odds without dominating them: a five-star coach is twice
  // as likely as an unrated one, not fifty times.
  const quality = 1 + (coach.ratingCount > 0 ? coach.ratingAverage / 5 : 0)
  return boost * quality
}

/**
 * Weighted random selection without replacement.
 *
 * `rng` is injected so the behaviour is testable; production passes
 * Math.random.
 */
export function pickRecommendations(
  coaches: RecommendableCoach[],
  count: number,
  rng: () => number = Math.random
): RecommendableCoach[] {
  const pool = coaches.filter(isRecommendable)
  const chosen: RecommendableCoach[] = []

  while (chosen.length < count && pool.length > 0) {
    const total = pool.reduce((sum, c) => sum + selectionWeight(c), 0)
    let ticket = rng() * total

    // Default to the last element: floating-point drift can leave `ticket`
    // marginally above the running total, and falling through with nobody
    // selected would silently return short.
    let index = pool.length - 1
    for (let i = 0; i < pool.length; i++) {
      ticket -= selectionWeight(pool[i])
      if (ticket <= 0) {
        index = i
        break
      }
    }

    chosen.push(pool[index])
    pool.splice(index, 1)
  }

  return chosen
}

/** Eligible coaches from the marketplace, unranked. */
export async function loadRecommendableCoaches(): Promise<RecommendableCoach[]> {
  const rows = await prisma.coachProfile.findMany({
    where: { isPublished: true, acceptingClients: true },
    select: {
      id: true,
      handle: true,
      displayName: true,
      title: true,
      avatar: true,
      specialties: true,
      ratingAverage: true,
      ratingCount: true,
      isFeatured: true,
      isPublished: true,
      acceptingClients: true,
    },
  })
  return rows
}

/**
 * The coach-handoff list for a SEVERE escalation (Slice 3 chatrestore
 * spec): "VETTED, HIGH-RANKING, ACTIVE coaches" -- a deliberately narrower,
 * ranked list, not the fairness-weighted rotation `pickRecommendations`
 * gives an ordinary "I'd like a counsellor" request. A crisis is not the
 * moment to spread the load evenly across the marketplace; it is the moment
 * to name the coaches most likely to be reliable and available right now.
 */
export interface VettedCoach extends RecommendableCoach {
  /** Backed by an approved Counselor registry row -- the credential check, not just a listing. */
  isVetted: boolean
  updatedAt: Date
}

/** A coach counts as recently active if their listing moved within this window. */
export const RECENT_ACTIVITY_WINDOW_MS = 90 * 24 * 60 * 60 * 1000
/** "High-ranking" floor -- must be earned by real reviews, not just boosted. */
export const HIGH_RANKING_MIN_RATING = 4
export const DEFAULT_HANDOFF_COUNT = 3

export async function loadVettedCoaches(): Promise<VettedCoach[]> {
  const rows = await prisma.coachProfile.findMany({
    where: { isPublished: true, acceptingClients: true },
    select: {
      id: true,
      handle: true,
      displayName: true,
      title: true,
      avatar: true,
      specialties: true,
      ratingAverage: true,
      ratingCount: true,
      isFeatured: true,
      isPublished: true,
      acceptingClients: true,
      updatedAt: true,
      counselor: { select: { isApproved: true } },
    },
  })
  return rows.map((r) => ({
    id: r.id,
    handle: r.handle,
    displayName: r.displayName,
    title: r.title,
    avatar: r.avatar,
    specialties: r.specialties,
    ratingAverage: r.ratingAverage,
    ratingCount: r.ratingCount,
    isFeatured: r.isFeatured,
    isPublished: r.isPublished,
    acceptingClients: r.acceptingClients,
    updatedAt: r.updatedAt,
    isVetted: r.counselor?.isApproved === true,
  }))
}

export function isVettedActiveHighRanking(coach: VettedCoach, now: Date = new Date()): boolean {
  if (!coach.isPublished || !coach.acceptingClients) return false
  if (!coach.isVetted) return false
  if (coach.ratingCount === 0 || coach.ratingAverage < HIGH_RANKING_MIN_RATING) return false
  if (now.getTime() - coach.updatedAt.getTime() > RECENT_ACTIVITY_WINDOW_MS) return false
  return true
}

/** Ranked (not randomised) -- best rating, then most-reviewed, first. */
export function pickVettedCoaches(
  coaches: VettedCoach[],
  count: number = DEFAULT_HANDOFF_COUNT,
  now: Date = new Date()
): VettedCoach[] {
  return coaches
    .filter((c) => isVettedActiveHighRanking(c, now))
    .sort((a, b) => b.ratingAverage - a.ratingAverage || b.ratingCount - a.ratingCount)
    .slice(0, count)
}
