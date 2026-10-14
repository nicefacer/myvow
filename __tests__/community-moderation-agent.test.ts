import { moderateCommunityContent } from '@/lib/ai/agents'

describe('moderateCommunityContent', () => {
  const saved = process.env.TOGETHER_API_KEY

  afterEach(() => {
    process.env.TOGETHER_API_KEY = saved
  })

  it('degrades to APPROVED (never blocks posting) when no model key is configured', async () => {
    delete process.env.TOGETHER_API_KEY
    const result = await moderateCommunityContent({ content: 'Please pray for my marriage.' })
    expect(result).toEqual({ status: 'APPROVED' })
  })
})
