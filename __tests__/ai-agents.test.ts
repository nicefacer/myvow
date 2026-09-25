import { moderateTestimonial } from '@/lib/ai/agents'

describe('moderateTestimonial', () => {
  const saved = process.env.TOGETHER_API_KEY

  afterEach(() => {
    process.env.TOGETHER_API_KEY = saved
  })

  it('degrades to unflagged when no model key is configured', async () => {
    delete process.env.TOGETHER_API_KEY
    const result = await moderateTestimonial({ title: 'My story', body: 'God is faithful.' })
    expect(result).toEqual({ flagged: false })
  })
})
