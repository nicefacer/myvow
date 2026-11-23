import { MAX_SEARCH_LIMIT } from '@/lib/sermons/search'
import {
  candidatePool,
  finalK,
  perSermonCap,
  rerankTimeoutMs,
  rerankBaseUrl,
} from '@/lib/retrieval/config'

const ORIGINAL_ENV = process.env

describe('retrieval config', () => {
  beforeEach(() => {
    process.env = { ...ORIGINAL_ENV }
    delete process.env.RETRIEVAL_CANDIDATE_POOL
    delete process.env.RETRIEVAL_FINAL_K
    delete process.env.RETRIEVAL_PER_SERMON_CAP
    delete process.env.RERANK_TIMEOUT_MS
    delete process.env.RERANK_BASE_URL
  })

  afterEach(() => {
    process.env = ORIGINAL_ENV
  })

  it('defaults to a pool of 20, final k of 6, cap of 2, timeout of 2000', () => {
    expect([candidatePool(), finalK(), perSermonCap(), rerankTimeoutMs()]).toEqual([20, 6, 2, 2000])
  })

  it('clamps the pool to MAX_SEARCH_LIMIT', () => {
    process.env.RETRIEVAL_CANDIDATE_POOL = '500'
    expect(candidatePool()).toBe(MAX_SEARCH_LIMIT)
  })

  it('clamps final k to the pool, so k can never exceed what is fetched', () => {
    process.env.RETRIEVAL_CANDIDATE_POOL = '4'
    process.env.RETRIEVAL_FINAL_K = '50'
    expect(finalK()).toBe(4)
  })

  it.each(['0', '-3', 'abc', '2.5', ''])('falls back to the default for %p', (raw) => {
    process.env.RETRIEVAL_CANDIDATE_POOL = raw
    expect(candidatePool()).toBe(20)
  })

  it('reports no reranker when RERANK_BASE_URL is unset', () => {
    delete process.env.RERANK_BASE_URL
    expect(rerankBaseUrl()).toBeUndefined()
  })
})
