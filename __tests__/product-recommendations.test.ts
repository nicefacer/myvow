import { getProductRecommendations } from '@/lib/ai/agents'

describe('getProductRecommendations', () => {
  const saved = process.env.TOGETHER_API_KEY

  afterEach(() => {
    process.env.TOGETHER_API_KEY = saved
  })

  it('degrades to an empty list (caller falls back to featured/newest) when no model key is configured', async () => {
    delete process.env.TOGETHER_API_KEY
    expect(await getProductRecommendations('some-user-id')).toEqual([])
  })

  it('degrades to an empty list for a null/undefined userId, even with a key', async () => {
    process.env.TOGETHER_API_KEY = 'test-key'
    expect(await getProductRecommendations(null)).toEqual([])
    expect(await getProductRecommendations(undefined)).toEqual([])
  })
})
