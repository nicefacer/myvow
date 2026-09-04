import { isPaidAiTier, priceIdForTier } from '@/lib/ai-subscription'

describe('isPaidAiTier', () => {
  it('accepts the two paid tiers', () => {
    expect(isPaidAiTier('STANDER')).toBe(true)
    expect(isPaidAiTier('MIRACLE')).toBe(true)
  })
  it('rejects everything else', () => {
    for (const v of ['FREE', 'GUEST', 'stander', '', undefined, null, 5]) {
      expect(isPaidAiTier(v)).toBe(false)
    }
  })
})

describe('priceIdForTier', () => {
  const saved = { ...process.env }
  afterEach(() => {
    process.env.STRIPE_PRICE_STANDER = saved.STRIPE_PRICE_STANDER
    process.env.STRIPE_PRICE_MIRACLE = saved.STRIPE_PRICE_MIRACLE
  })

  it('returns the configured price id per tier', () => {
    process.env.STRIPE_PRICE_STANDER = 'price_stander_123'
    process.env.STRIPE_PRICE_MIRACLE = 'price_miracle_456'
    expect(priceIdForTier('STANDER')).toBe('price_stander_123')
    expect(priceIdForTier('MIRACLE')).toBe('price_miracle_456')
  })

  it('throws when the env price id is unset, rather than returning empty', () => {
    delete process.env.STRIPE_PRICE_STANDER
    expect(() => priceIdForTier('STANDER')).toThrow(/STRIPE_PRICE_STANDER/)
  })
})
