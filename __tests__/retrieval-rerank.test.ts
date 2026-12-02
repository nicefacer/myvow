import { rerankCandidates, teiRerankAdapter } from '@/lib/retrieval/rerank'
import type { Candidate } from '@/lib/retrieval/types'

const ORIGINAL_ENV = process.env

function cands(n: number): Candidate[] {
  return Array.from({ length: n }, (_, i) => ({
    text: `c${i}`,
    provenance: 'sermon' as const,
    firstStageScore: 1 - i * 0.1,
    rerankScore: null,
    hit: {
      sermonId: `s${i}`,
      sermonTitle: `Sermon ${i}`,
      preacher: null,
      ordinal: i,
      content: `c${i}`,
      similarity: 1 - i * 0.1,
    },
  }))
}

function mockFetchJson(body: unknown) {
  return jest
    .spyOn(globalThis, 'fetch')
    .mockResolvedValue(new Response(JSON.stringify(body), { status: 200 }))
}

function mockFetchStatus(status: number) {
  return jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('nope', { status }))
}

function fetchCall(): [string, RequestInit & { headers: Record<string, string> }] {
  const spy = globalThis.fetch as unknown as jest.SpyInstance
  return spy.mock.calls[0]
}

describe('retrieval rerank', () => {
  let warn: jest.SpyInstance

  beforeEach(() => {
    process.env = { ...ORIGINAL_ENV }
    delete process.env.RERANK_BASE_URL
    delete process.env.RERANK_API_KEY
    delete process.env.RERANK_TIMEOUT_MS
    delete process.env.RERANK_MODEL
    // The degrade paths log a failure class; keep the test output clean and
    // let the tests assert on exactly what was logged.
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
  })

  afterEach(() => {
    jest.restoreAllMocks()
    process.env = ORIGINAL_ENV
  })

  describe('rerankCandidates', () => {
    it('is off, and reports it, when no base URL is set', async () => {
      const out = await rerankCandidates('q', cands(3))
      expect(out.reranked).toBe(false)
      expect(out.candidates.map((c) => c.text)).toEqual(['c0', 'c1', 'c2'])
      expect(warn).not.toHaveBeenCalled()
    })

    it('REGRESSION: never reaches a vendor when no base URL is set', async () => {
      const fetchSpy = jest.spyOn(globalThis, 'fetch')
      await rerankCandidates('q', cands(2))
      expect(fetchSpy).not.toHaveBeenCalled()
      expect(warn).not.toHaveBeenCalled()
    })

    it('reorders by score and records each score on its own candidate', async () => {
      const adapter = { score: async () => [0.1, 0.9, 0.5] }
      const out = await rerankCandidates('q', cands(3), adapter)
      expect(out.reranked).toBe(true)
      expect(out.candidates.map((c) => c.text)).toEqual(['c1', 'c2', 'c0'])
      expect(out.candidates.map((c) => c.rerankScore)).toEqual([0.9, 0.5, 0.1])
    })

    it('does not mutate the input candidates', async () => {
      const input = cands(2)
      await rerankCandidates('q', input, { score: async () => [0.1, 0.9] })
      expect(input.map((c) => c.rerankScore)).toEqual([null, null])
      expect(input.map((c) => c.text)).toEqual(['c0', 'c1'])
    })

    // REGRESSION: a mis-paired score attributes one preacher's words to
    // another sermon. Degrade rather than guess.
    it.each([
      ['too few scores', [0.1, 0.2]],
      ['too many scores', [0.1, 0.2, 0.3, 0.4]],
      ['an empty array', []],
    ])('degrades on %s', async (_label, scores) => {
      const out = await rerankCandidates('q', cands(3), { score: async () => scores })
      expect(out.reranked).toBe(false)
      expect(out.candidates.map((c) => c.text)).toEqual(['c0', 'c1', 'c2'])
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('shape'))
      expect(warn).toHaveBeenCalledTimes(1)
    })

    it.each([[NaN], [Infinity], [null as unknown as number]])(
      'degrades when a score is %p',
      async (bad) => {
        const out = await rerankCandidates('q', cands(3), { score: async () => [0.5, bad, 0.1] })
        expect(out.reranked).toBe(false)
        expect(out.candidates.map((c) => c.text)).toEqual(['c0', 'c1', 'c2'])
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('non-finite'))
        expect(warn).toHaveBeenCalledTimes(1)
      }
    )

    it('degrades when the adapter rejects, and does not throw', async () => {
      const out = await rerankCandidates('q', cands(2), {
        score: async () => {
          throw new Error('upstream down')
        },
      })
      expect(out.reranked).toBe(false)
      expect(out.candidates).toHaveLength(2)
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('error'))
      expect(warn).toHaveBeenCalledTimes(1)
    })

    it('degrades when the adapter exceeds the timeout', async () => {
      let slowTimer: ReturnType<typeof setTimeout> | undefined
      process.env.RERANK_TIMEOUT_MS = '10'
      const out = await rerankCandidates('q', cands(2), {
        score: () =>
          new Promise((resolve) => {
            slowTimer = setTimeout(() => resolve([0.9, 0.1]), 200)
          }),
      })
      clearTimeout(slowTimer)
      expect(out.reranked).toBe(false)
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('timeout'))
      expect(warn).toHaveBeenCalledTimes(1)
    })

    it('logs the failure class only, never the query or passage text', async () => {
      await rerankCandidates('my secret question', cands(2), {
        score: async () => {
          throw new Error('passage c0 my secret question')
        },
      })
      const logged = JSON.stringify(warn.mock.calls)
      expect(logged).not.toContain('secret')
      expect(logged).not.toContain('c0')
    })

    it('returns an empty list unchanged without calling the adapter', async () => {
      const score = jest.fn()
      const out = await rerankCandidates('q', [], { score })
      expect(score).not.toHaveBeenCalled()
      expect(out.candidates).toEqual([])
      expect(out.reranked).toBe(false)
    })

    it('uses the self-hosted adapter when a base URL is set and none is injected', async () => {
      process.env.RERANK_BASE_URL = 'http://rerank.internal'
      mockFetchJson([
        { index: 1, score: 0.9 },
        { index: 0, score: 0.1 },
      ])
      const out = await rerankCandidates('q', cands(2))
      expect(out.reranked).toBe(true)
      expect(out.candidates.map((c) => c.text)).toEqual(['c1', 'c0'])
    })

    it('classifies an HTTP failure as http', async () => {
      process.env.RERANK_BASE_URL = 'http://rerank.internal'
      mockFetchStatus(503)
      const out = await rerankCandidates('q', cands(2))
      expect(out.reranked).toBe(false)
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('http'))
      expect(warn).toHaveBeenCalledTimes(1)
    })
  })

  describe('teiRerankAdapter', () => {
    it('posts to <base>/rerank and maps scores back into input order', async () => {
      process.env.RERANK_BASE_URL = 'http://rerank.internal/'
      mockFetchJson([
        { index: 1, score: 0.8 },
        { index: 0, score: 0.2 },
      ])
      await expect(teiRerankAdapter.score('q', ['a', 'b'])).resolves.toEqual([0.2, 0.8])
      const [url, init] = fetchCall()
      expect(url).toBe('http://rerank.internal/rerank')
      expect(JSON.parse(init.body as string)).toEqual({
        query: 'q',
        texts: ['a', 'b'],
        model: 'BAAI/bge-reranker-base',
      })
      expect(init.headers.authorization).toBeUndefined()
      expect(init.signal).toBeDefined()
    })

    it('sends the model named by RERANK_MODEL, not a hardcoded default', async () => {
      process.env.RERANK_BASE_URL = 'http://rerank.internal'
      process.env.RERANK_MODEL = 'acme/custom-reranker-v9'
      mockFetchJson([{ index: 0, score: 0.2 }])
      await teiRerankAdapter.score('q', ['a'])
      expect(JSON.parse(fetchCall()[1].body as string).model).toBe('acme/custom-reranker-v9')
    })

    it('sends a bearer token when an API key is set', async () => {
      process.env.RERANK_BASE_URL = 'http://rerank.internal'
      process.env.RERANK_API_KEY = 'k'
      mockFetchJson([{ index: 0, score: 0.2 }])
      await teiRerankAdapter.score('q', ['a'])
      expect(fetchCall()[1].headers.authorization).toBe('Bearer k')
    })

    it('rejects on a non-2xx response', async () => {
      process.env.RERANK_BASE_URL = 'http://rerank.internal'
      mockFetchStatus(503)
      await expect(teiRerankAdapter.score('q', ['a'])).rejects.toThrow()
    })

    it('rejects, rather than guess, when an index is repeated or out of range', async () => {
      process.env.RERANK_BASE_URL = 'http://rerank.internal'
      mockFetchJson([
        { index: 0, score: 0.2 },
        { index: 0, score: 0.3 },
      ])
      await expect(teiRerankAdapter.score('q', ['a', 'b'])).rejects.toThrow()
      mockFetchJson([
        { index: 5, score: 0.2 },
        { index: 0, score: 0.3 },
      ])
      await expect(teiRerankAdapter.score('q', ['a', 'b'])).rejects.toThrow()
    })

    it('rejects a non-array response body', async () => {
      process.env.RERANK_BASE_URL = 'http://rerank.internal'
      mockFetchJson({ scores: [0.1, 0.2] })
      await expect(teiRerankAdapter.score('q', ['a', 'b'])).rejects.toThrow('non-array body')
    })

    it('rejects a pair whose score is not a finite number', async () => {
      process.env.RERANK_BASE_URL = 'http://rerank.internal'
      mockFetchJson([
        { index: 0, score: 'x' },
        { index: 1, score: 0.3 },
      ])
      await expect(teiRerankAdapter.score('q', ['a', 'b'])).rejects.toThrow()
    })

    it('rejects, without calling fetch, when no base URL is configured', async () => {
      const fetchSpy = jest.spyOn(globalThis, 'fetch')
      await expect(teiRerankAdapter.score('q', ['a'])).rejects.toThrow()
      expect(fetchSpy).not.toHaveBeenCalled()
    })
  })
})
