/**
 * Slice 24: the marketplace ranking formula (owner-confirmed via Slice 22
 * section 4.4 -- presence and response time were RECORDED by Slice 22 so this
 * slice could rank on them once the numbers existed).
 *
 * Pure and database-free: the directory gathers each coach's signals and this
 * turns them into one score in [0, 1]. Five signals, each scored 0..1:
 *
 *   rating      Bayesian-smoothed star rating, so two 5-star reviews cannot
 *               outrank fifty 4.8s. Prior: RATING_PRIOR_MEAN over
 *               RATING_PRIOR_WEIGHT phantom reviews.
 *   response    median minutes to first reply, on a log scale: within an hour
 *               is full marks, two days or slower is zero.
 *   activity    how recently the coach was on MyVow (UserPresence).
 *   engagement  search click-through rate over the last 30 days, against a
 *               10% benchmark.
 *   completed   finished paid work (released sessions, accepted service
 *               orders), saturating so volume helps but never dominates.
 *
 * Thin data is NEUTRAL, not zero: a signal below its floor scores 0.5, so a
 * new coach is neither buried nor promoted by noise -- the same honesty as My
 * Bookings' "not enough data yet". A coach not accepting clients is damped.
 *
 * Paid boosts are applied AFTER this, by sortForContext: a live boost leads
 * its own placement regardless of score, ordered by purchase recency, never
 * by amount paid.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

export const RATING_PRIOR_MEAN = 4.0
export const RATING_PRIOR_WEIGHT = 5
/** Below this many search impressions in the window, click-through is not scored. */
export const IMPRESSION_FLOOR = 50
/** The click-through rate that earns full engagement marks. */
export const CTR_BENCHMARK = 0.1
export const NEUTRAL = 0.5
/** Score multiplier for a coach who is not accepting new clients. */
export const NOT_ACCEPTING_FACTOR = 0.85

export const RANKING_WEIGHTS = {
  rating: 0.35,
  response: 0.2,
  activity: 0.15,
  engagement: 0.15,
  completed: 0.15,
} as const

export type RankingSignals = {
  ratingAverage: number
  ratingCount: number
  /** Median minutes to first reply, or null below the thread floor. */
  responseMinutes: number | null
  lastSeenAt: Date | null
  /** Search impressions and clicks in the last 30 days. */
  impressions: number
  clicks: number
  /** Finished paid work in the last 180 days. */
  completed: number
  acceptingClients: boolean
}

export type RankingParts = Record<keyof typeof RANKING_WEIGHTS, number>

export type RankingResult = {
  score: number
  parts: RankingParts
  /** Signals that scored NEUTRAL for want of data. */
  thin: (keyof RankingParts)[]
}

const clamp01 = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0)
const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

export function ratingPart(average: number, count: number): number {
  const n = Math.max(0, count)
  const smoothed = (Math.max(0, average) * n + RATING_PRIOR_MEAN * RATING_PRIOR_WEIGHT) / (n + RATING_PRIOR_WEIGHT)
  return clamp01(smoothed / 5)
}

/** 1 within an hour, 0 at two days or slower, log scale between. Null is neutral. */
export function responsePart(minutes: number | null): number {
  if (minutes === null) return NEUTRAL
  const fast = 60
  const slow = 2 * 24 * 60
  if (minutes <= fast) return 1
  if (minutes >= slow) return 0
  return clamp01(1 - Math.log(minutes / fast) / Math.log(slow / fast))
}

export function activityPart(lastSeenAt: Date | null, now: Date): number {
  if (!lastSeenAt) return 0.1
  const ago = now.getTime() - lastSeenAt.getTime()
  if (ago <= 15 * MINUTE) return 1
  if (ago <= DAY) return 0.8
  if (ago <= 7 * DAY) return 0.5
  if (ago <= 30 * DAY) return 0.3
  return 0.1
}

export function engagementPart(impressions: number, clicks: number): number {
  if (impressions < IMPRESSION_FLOOR) return NEUTRAL
  return clamp01(clicks / impressions / CTR_BENCHMARK)
}

/** 0 with none, 0.5 at five, approaching 1 with volume. */
export function completedPart(completed: number): number {
  const c = Math.max(0, completed)
  return c / (c + 5)
}

export function rankScore(signals: RankingSignals, now: Date = new Date()): RankingResult {
  const parts: RankingParts = {
    rating: ratingPart(signals.ratingAverage, signals.ratingCount),
    response: responsePart(signals.responseMinutes),
    activity: activityPart(signals.lastSeenAt, now),
    engagement: engagementPart(signals.impressions, signals.clicks),
    completed: completedPart(signals.completed),
  }
  const thin: (keyof RankingParts)[] = []
  if (signals.ratingCount === 0) thin.push('rating')
  if (signals.responseMinutes === null) thin.push('response')
  if (signals.impressions < IMPRESSION_FLOOR) thin.push('engagement')

  let score = 0
  for (const key of Object.keys(RANKING_WEIGHTS) as (keyof RankingParts)[]) {
    score += RANKING_WEIGHTS[key] * parts[key]
  }
  if (!signals.acceptingClients) score *= NOT_ACCEPTING_FACTOR
  return { score: Math.round(clamp01(score) * 10_000) / 10_000, parts, thin }
}

/**
 * The key the directory sorts by: the score, or the rating scaled to [0, 1]
 * for a listing that was not scored (samples, or a scoring failure). Pure, so
 * the server and the client-side filters order identically.
 */
export function directoryRank(coach: { rank?: number; rating: number }): number {
  return coach.rank ?? coach.rating / 5
}
