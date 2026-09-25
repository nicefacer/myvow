import {
  isVettedActiveHighRanking,
  pickVettedCoaches,
  HIGH_RANKING_MIN_RATING,
  RECENT_ACTIVITY_WINDOW_MS,
  type VettedCoach,
} from '@/lib/coach-recommendations'

function makeCoach(overrides: Partial<VettedCoach> = {}): VettedCoach {
  return {
    id: 'c1',
    handle: 'coach-one',
    displayName: 'Coach One',
    title: 'Licensed Therapist',
    avatar: null,
    specialties: [],
    ratingAverage: 4.8,
    ratingCount: 20,
    isFeatured: false,
    isPublished: true,
    acceptingClients: true,
    isVetted: true,
    updatedAt: new Date(),
    ...overrides,
  }
}

describe('isVettedActiveHighRanking', () => {
  it('accepts a published, accepting, vetted, highly-rated, recently-active coach', () => {
    expect(isVettedActiveHighRanking(makeCoach())).toBe(true)
  })

  it('rejects an unpublished coach', () => {
    expect(isVettedActiveHighRanking(makeCoach({ isPublished: false }))).toBe(false)
  })

  it('rejects a coach not accepting clients', () => {
    expect(isVettedActiveHighRanking(makeCoach({ acceptingClients: false }))).toBe(false)
  })

  it('rejects a coach whose listing is not backed by an approved Counselor row', () => {
    expect(isVettedActiveHighRanking(makeCoach({ isVetted: false }))).toBe(false)
  })

  it('rejects a coach below the high-ranking floor', () => {
    expect(isVettedActiveHighRanking(makeCoach({ ratingAverage: HIGH_RANKING_MIN_RATING - 0.1 }))).toBe(false)
  })

  it('rejects an unrated coach even if isFeatured', () => {
    expect(isVettedActiveHighRanking(makeCoach({ ratingCount: 0, isFeatured: true }))).toBe(false)
  })

  it('rejects a coach whose listing has gone stale', () => {
    const stale = new Date(Date.now() - RECENT_ACTIVITY_WINDOW_MS - 60_000)
    expect(isVettedActiveHighRanking(makeCoach({ updatedAt: stale }))).toBe(false)
  })
})

describe('pickVettedCoaches', () => {
  it('ranks by rating then review count, never randomised', () => {
    const coaches = [
      makeCoach({ id: 'a', handle: 'a', ratingAverage: 4.2, ratingCount: 50 }),
      makeCoach({ id: 'b', handle: 'b', ratingAverage: 4.9, ratingCount: 10 }),
      makeCoach({ id: 'c', handle: 'c', ratingAverage: 4.9, ratingCount: 30 }),
    ]
    const picked = pickVettedCoaches(coaches, 3)
    expect(picked.map((c) => c.handle)).toEqual(['c', 'b', 'a'])
  })

  it('excludes ineligible coaches and respects the count', () => {
    const coaches = [
      makeCoach({ id: 'a', handle: 'a', isVetted: false }),
      makeCoach({ id: 'b', handle: 'b' }),
      makeCoach({ id: 'c', handle: 'c' }),
    ]
    const picked = pickVettedCoaches(coaches, 1)
    expect(picked).toHaveLength(1)
    expect(picked[0].handle).not.toBe('a')
  })
})
