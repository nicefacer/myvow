import { supportAgent } from '@/lib/ai/agents'

describe('supportAgent', () => {
  const saved = process.env.TOGETHER_API_KEY

  afterEach(() => {
    process.env.TOGETHER_API_KEY = saved
  })

  it('degrades to an honest fallback and escalates when no model key is configured', async () => {
    delete process.env.TOGETHER_API_KEY
    const result = await supportAgent({ message: 'How do I cancel my plan?' })
    expect(result.shouldEscalate).toBe(true)
    expect(result.reply.length).toBeGreaterThan(0)
  })
})
