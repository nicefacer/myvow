/**
 * Boost placement.
 *
 * The rule under test is why this ranking is JavaScript and not an `orderBy`:
 * SQL would have to sort on `boostedUntil DESC NULLS LAST`, and that ranks an
 * EXPIRED boost above a listing that never bought one -- so a boost bought
 * last March would outrank an honest listing forever. The comparison that
 * matters is `boostedUntil > now`, which is a predicate, not a sort key.
 */
import { getCoaches } from '@/lib/coach-directory'

// The module reads the database; these tests exercise only the exported
// ranking behaviour through a stubbed client.
const findMany = jest.fn()

jest.mock('@/lib/prisma', () => ({
  prisma: {
    coachProfile: {
      findMany: (...args: unknown[]) => findMany(...args),
      findFirst: jest.fn(),
    },
  },
}))

const HOUR = 60 * 60 * 1000

function profile(over: Partial<Record<string, unknown>> = {}) {
  return {
    id: 'p1',
    userId: 'u1',
    handle: 'h1',
    displayName: 'Coach',
    title: 'Coach',
    avatar: null,
    coverImage: null,
    ratingAverage: 0,
    ratingCount: 0,
    startingRate: null,
    rateCurrency: 'USD',
    location: null,
    languages: [],
    specialties: [],
    about: '',
    isFeatured: false,
    acceptingClients: true,
    theme: 'PLUM',
    boostedUntil: null,
    services: [],
    testimonials: [],
    ...over,
  }
}

beforeEach(() => {
  findMany.mockReset()
})

describe('boost placement in the coach directory', () => {
  it('puts a live boost ahead of an unboosted coach', async () => {
    findMany.mockResolvedValue([
      profile({ id: 'plain', handle: 'plain' }),
      profile({ id: 'boosted', handle: 'boosted', boostedUntil: new Date(Date.now() + HOUR) }),
    ])
    const { coaches } = await getCoaches()
    expect(coaches.map((c) => c.handle)).toEqual(['boosted', 'plain'])
  })

  it('does NOT let an expired boost outrank an unboosted coach', async () => {
    findMany.mockResolvedValue([
      profile({ id: 'plain', handle: 'plain' }),
      profile({ id: 'stale', handle: 'stale', boostedUntil: new Date(Date.now() - HOUR) }),
    ])
    const { coaches } = await getCoaches()
    // An expired boost is worth exactly nothing, so the database order stands.
    expect(coaches.map((c) => c.handle)).toEqual(['plain', 'stale'])
  })

  it('keeps isFeatured above a paid boost -- admin placement is not for sale', async () => {
    findMany.mockResolvedValue([
      profile({ id: 'boosted', handle: 'boosted', boostedUntil: new Date(Date.now() + HOUR) }),
      profile({ id: 'featured', handle: 'featured', isFeatured: true }),
    ])
    const { coaches } = await getCoaches()
    expect(coaches.map((c) => c.handle)).toEqual(['featured', 'boosted'])
  })

  it('leaves the database order alone among equally boosted coaches', async () => {
    const until = new Date(Date.now() + HOUR)
    findMany.mockResolvedValue([
      profile({ id: 'a', handle: 'a', boostedUntil: until }),
      profile({ id: 'b', handle: 'b', boostedUntil: until }),
      profile({ id: 'c', handle: 'c', boostedUntil: until }),
    ])
    const { coaches } = await getCoaches()
    expect(coaches.map((c) => c.handle)).toEqual(['a', 'b', 'c'])
  })

  it('shows the boosted badge for a live paid boost, not just for isFeatured', async () => {
    findMany.mockResolvedValue([
      profile({ handle: 'paid', boostedUntil: new Date(Date.now() + HOUR) }),
    ])
    const { coaches } = await getCoaches()
    expect(coaches[0].isBoosted).toBe(true)
  })

  it('does not show the badge for an expired boost', async () => {
    findMany.mockResolvedValue([
      profile({ handle: 'stale', boostedUntil: new Date(Date.now() - HOUR) }),
    ])
    const { coaches } = await getCoaches()
    expect(coaches[0].isBoosted).toBe(false)
  })

  it('lifts a live-boosted service card above the coach own sort order', async () => {
    findMany.mockResolvedValue([
      profile({
        handle: 'c',
        services: [
          { id: 's1', title: 'First', deliveryMode: 'VIDEO', sortOrder: 0, isListed: true, priceCents: 0, currency: 'USD', boostedUntil: null },
          { id: 's2', title: 'Boosted', deliveryMode: 'VIDEO', sortOrder: 1, isListed: true, priceCents: 0, currency: 'USD', boostedUntil: new Date(Date.now() + HOUR) },
        ],
      }),
    ])
    const { coaches } = await getCoaches()
    expect(coaches[0].services.map((s) => s.title)).toEqual(['Boosted', 'First'])
  })

  it('does not lift a service whose boost has expired', async () => {
    findMany.mockResolvedValue([
      profile({
        handle: 'c',
        services: [
          { id: 's1', title: 'First', deliveryMode: 'VIDEO', sortOrder: 0, isListed: true, priceCents: 0, currency: 'USD', boostedUntil: null },
          { id: 's2', title: 'Stale', deliveryMode: 'VIDEO', sortOrder: 1, isListed: true, priceCents: 0, currency: 'USD', boostedUntil: new Date(Date.now() - HOUR) },
        ],
      }),
    ])
    const { coaches } = await getCoaches()
    expect(coaches[0].services.map((s) => s.title)).toEqual(['First', 'Stale'])
  })
})
