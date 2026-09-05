import {
  isRecommendable,
  selectionWeight,
  pickRecommendations,
  type RecommendableCoach,
} from '@/lib/coach-recommendations'

const coach = (over: Partial<RecommendableCoach> = {}): RecommendableCoach => ({
  id: 'c1',
  handle: 'jane-doe',
  displayName: 'Jane Doe',
  title: 'Licensed Marriage & Family Therapist',
  avatar: null,
  specialties: [],
  ratingAverage: 0,
  ratingCount: 0,
  isFeatured: false,
  isPublished: true,
  acceptingClients: true,
  ...over,
})

describe('isRecommendable', () => {
  // "for a coach to appear on this recommendation, they will have a score or
  // they can boost their profile to be seen"
  it('includes a coach who has a score', () => {
    expect(isRecommendable(coach({ ratingCount: 3, ratingAverage: 4.5 }))).toBe(true)
  })

  it('includes a coach who has boosted, even with no reviews yet', () => {
    expect(isRecommendable(coach({ isFeatured: true }))).toBe(true)
  })

  it('excludes a coach with neither a score nor a boost', () => {
    expect(isRecommendable(coach())).toBe(false)
  })

  it('excludes an unpublished coach however good their rating', () => {
    expect(isRecommendable(coach({ ratingCount: 50, ratingAverage: 5, isPublished: false }))).toBe(
      false
    )
  })

  // Recommending someone with a full book wastes the moment a person finally
  // asked for help.
  it('excludes a coach who is not accepting clients', () => {
    expect(isRecommendable(coach({ ratingCount: 9, acceptingClients: false }))).toBe(false)
  })
})

describe('selectionWeight', () => {
  it('weights a boosted coach above an unboosted one of equal rating', () => {
    const a = coach({ isFeatured: true, ratingAverage: 4, ratingCount: 2 })
    const b = coach({ isFeatured: false, ratingAverage: 4, ratingCount: 2 })
    expect(selectionWeight(a)).toBeGreaterThan(selectionWeight(b))
  })

  it('weights a higher-rated coach above a lower-rated one', () => {
    const a = coach({ ratingAverage: 5, ratingCount: 4 })
    const b = coach({ ratingAverage: 2, ratingCount: 4 })
    expect(selectionWeight(a)).toBeGreaterThan(selectionWeight(b))
  })

  // Every eligible coach must be reachable. A zero weight would freeze someone
  // out of the rotation permanently.
  it('never returns a weight of zero for an eligible coach', () => {
    expect(selectionWeight(coach({ isFeatured: true }))).toBeGreaterThan(0)
    expect(selectionWeight(coach({ ratingCount: 1, ratingAverage: 0 }))).toBeGreaterThan(0)
  })
})

describe('pickRecommendations', () => {
  const pool = [
    coach({ id: 'a', handle: 'a', ratingCount: 5, ratingAverage: 5 }),
    coach({ id: 'b', handle: 'b', ratingCount: 5, ratingAverage: 4 }),
    coach({ id: 'c', handle: 'c', isFeatured: true }),
    coach({ id: 'd', handle: 'd', ratingCount: 2, ratingAverage: 3 }),
    coach({ id: 'e', handle: 'e' }), // ineligible: no score, no boost
  ]

  it('returns at most the requested count', () => {
    expect(pickRecommendations(pool, 3, () => 0.5)).toHaveLength(3)
  })

  it('never returns an ineligible coach', () => {
    const picked = pickRecommendations(pool, 5, () => 0.5)
    expect(picked.map((c) => c.id)).not.toContain('e')
  })

  it('never repeats a coach', () => {
    const ids = pickRecommendations(pool, 4, () => 0.5).map((c) => c.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('returns everything eligible when asked for more than exists', () => {
    expect(pickRecommendations(pool, 99, () => 0.5)).toHaveLength(4)
  })

  it('returns an empty list rather than throwing when nobody is eligible', () => {
    expect(pickRecommendations([coach({ id: 'x' })], 5, () => 0.5)).toEqual([])
  })

  it('handles an empty pool', () => {
    expect(pickRecommendations([], 5, () => 0.5)).toEqual([])
  })

  it('returns nothing when asked for none', () => {
    expect(pickRecommendations(pool, 0, () => 0.5)).toEqual([])
  })

  // The order must not be a fixed leaderboard: "these top 5, 10, 3, must be at
  // random". Two different random streams should be able to produce different
  // selections from the same pool.
  it('varies with the random stream rather than fixing an order', () => {
    const seq = (vals: number[]) => {
      let i = 0
      return () => vals[i++ % vals.length]
    }
    const first = pickRecommendations(pool, 2, seq([0.01, 0.01])).map((c) => c.id)
    const second = pickRecommendations(pool, 2, seq([0.99, 0.99])).map((c) => c.id)
    expect(first).not.toEqual(second)
  })

  it('gives an unboosted, well-rated coach a real chance of being picked', () => {
    const seen = new Set<string>()
    for (let i = 0; i < 200; i++) {
      pickRecommendations(pool, 1, Math.random).forEach((c) => seen.add(c.id))
    }
    // Over 200 draws every eligible coach should have appeared at least once.
    expect(seen.size).toBe(4)
  })
})
