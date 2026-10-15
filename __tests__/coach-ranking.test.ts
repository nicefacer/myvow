/**
 * Slice 24: the marketplace ranking formula (src/lib/coach-ranking.ts).
 * Pure and database-free.
 */
import {
  activityPart,
  CTR_BENCHMARK,
  directoryRank,
  engagementPart,
  IMPRESSION_FLOOR,
  NEUTRAL,
  rankScore,
  ratingPart,
  responsePart,
  type RankingSignals,
} from '@/lib/coach-ranking'

const now = new Date('2026-10-15T12:00:00Z')
const base: RankingSignals = {
  ratingAverage: 4.8,
  ratingCount: 20,
  responseMinutes: 60,
  lastSeenAt: now,
  impressions: 200,
  clicks: 20,
  completed: 5,
  acceptingClients: true,
}

describe('ratingPart', () => {
  it('REGRESSION: two perfect reviews do not outrank fifty strong ones', () => {
    expect(ratingPart(4.8, 50)).toBeGreaterThan(ratingPart(5, 2))
  })
  it('an unrated coach sits at the prior, not at zero', () => {
    expect(ratingPart(0, 0)).toBeCloseTo(4 / 5)
  })
})

describe('responsePart', () => {
  it('within the hour is full marks, two days is zero, and slower is worse', () => {
    expect(responsePart(30)).toBe(1)
    expect(responsePart(2 * 24 * 60)).toBe(0)
    expect(responsePart(120)).toBeGreaterThan(responsePart(600))
  })
  it('no data is neutral, never a penalty', () => {
    expect(responsePart(null)).toBe(NEUTRAL)
  })
})

describe('activityPart', () => {
  it('decays with time since last seen; never seen is lowest', () => {
    const minutesAgo = (m: number) => new Date(now.getTime() - m * 60_000)
    expect(activityPart(minutesAgo(5), now)).toBe(1)
    expect(activityPart(minutesAgo(60 * 5), now)).toBeGreaterThan(activityPart(minutesAgo(60 * 24 * 3), now))
    expect(activityPart(null, now)).toBeLessThan(activityPart(minutesAgo(60 * 24 * 20), now))
  })
})

describe('engagementPart', () => {
  it('is neutral below the impression floor, so noise cannot rank anyone', () => {
    expect(engagementPart(IMPRESSION_FLOOR - 1, IMPRESSION_FLOOR - 1)).toBe(NEUTRAL)
  })
  it('scores click-through against the benchmark, capped at 1', () => {
    expect(engagementPart(100, 100 * CTR_BENCHMARK)).toBe(1)
    expect(engagementPart(100, 5)).toBeCloseTo(0.5)
    expect(engagementPart(100, 90)).toBe(1)
  })
})

describe('rankScore', () => {
  it('stays within [0, 1] and marks thin signals', () => {
    const r = rankScore({ ...base, ratingCount: 0, responseMinutes: null, impressions: 0, clicks: 0 }, now)
    expect(r.score).toBeGreaterThanOrEqual(0)
    expect(r.score).toBeLessThanOrEqual(1)
    expect(r.thin.sort()).toEqual(['engagement', 'rating', 'response'])
  })
  it('a faster, more active coach outranks an otherwise identical slower one', () => {
    const slow = rankScore({ ...base, responseMinutes: 24 * 60, lastSeenAt: new Date(now.getTime() - 20 * 86_400_000) }, now)
    expect(rankScore(base, now).score).toBeGreaterThan(slow.score)
  })
  it('a coach not accepting clients is damped', () => {
    expect(rankScore({ ...base, acceptingClients: false }, now).score).toBeLessThan(rankScore(base, now).score)
  })
  it('a brand-new coach is not buried below a weak established one', () => {
    const fresh = rankScore({ ratingAverage: 0, ratingCount: 0, responseMinutes: null, lastSeenAt: now, impressions: 0, clicks: 0, completed: 0, acceptingClients: true }, now)
    const weak = rankScore({ ratingAverage: 2.5, ratingCount: 30, responseMinutes: 3000, lastSeenAt: new Date(now.getTime() - 60 * 86_400_000), impressions: 500, clicks: 2, completed: 1, acceptingClients: true }, now)
    expect(fresh.score).toBeGreaterThan(weak.score)
  })
})

describe('directoryRank', () => {
  it('uses the score when present and the scaled rating otherwise', () => {
    expect(directoryRank({ rank: 0.7, rating: 5 })).toBe(0.7)
    expect(directoryRank({ rating: 4 })).toBeCloseTo(0.8)
  })
})
