import type { SermonHit } from '@/lib/sermons/search'
import type { Candidate } from '@/lib/retrieval/types'
import { retrieve } from '@/lib/retrieval/pipeline'
import { sermonCandidates } from '@/lib/retrieval/candidates'
import { rerankCandidates, type RerankAdapter } from '@/lib/retrieval/rerank'
import { assemble } from '@/lib/retrieval/assemble'
import { EMBEDDING_DIMENSIONS } from '@/lib/sermons/embedding-config'

// The stages are replaced so the suite checks sequencing and what flows between
// them. assemble keeps its real behaviour but is spied on. The real config is
// kept: it imports MAX_SEARCH_LIMIT from the search module, which is not mocked.
jest.mock('@/lib/retrieval/candidates', () => ({ sermonCandidates: jest.fn() }))
jest.mock('@/lib/retrieval/rerank', () => ({
  ...jest.requireActual('@/lib/retrieval/rerank'),
  rerankCandidates: jest.fn(),
}))
jest.mock('@/lib/retrieval/assemble', () => {
  const actual = jest.requireActual('@/lib/retrieval/assemble')
  return { ...actual, assemble: jest.fn(actual.assemble) }
})

const CHURCH = 'church-a'
const VEC: number[] = new Array(EMBEDDING_DIMENSIONS).fill(0.25)

function cand(name: string, sermonId: string, score: number): Candidate {
  const hit: SermonHit = {
    sermonId,
    sermonTitle: `Title ${sermonId}`,
    preacher: 'A. Preacher',
    ordinal: 1,
    content: name,
    similarity: score,
  }
  return { text: name, provenance: 'sermon', firstStageScore: score, rerankScore: null, hit }
}

// What the first stage returns, in cosine order. Sermon s1 holds three of them.
const GATHERED = [
  cand('g0', 's1', 0.9),
  cand('g1', 's1', 0.8),
  cand('g2', 's1', 0.7),
  cand('g3', 's2', 0.6),
]
// What the reranker returns: a different order, and a different set (g2 gone),
// so a stage output that is dropped or swapped is visible in the result.
const RERANKED = [
  cand('r0', 's3', 0.3),
  cand('r1', 's3', 0.2),
  cand('r2', 's3', 0.15),
  cand('r3', 's4', 0.1),
]

const contents = (hits: SermonHit[]) => hits.map((h) => h.content)

const ORIGINAL_ENV = process.env

describe('retrieve', () => {
  beforeEach(() => {
    process.env = { ...ORIGINAL_ENV }
    for (const k of Object.keys(process.env)) {
      if (k.startsWith('RETRIEVAL_')) delete process.env[k]
    }
    jest.clearAllMocks()
    ;(sermonCandidates as jest.Mock).mockResolvedValue(GATHERED)
    ;(rerankCandidates as jest.Mock).mockResolvedValue({ candidates: RERANKED, reranked: true })
  })

  afterEach(() => {
    process.env = ORIGINAL_ENV
  })

  it('gathers, reranks, then assembles, in that order', async () => {
    const calls: string[] = []
    ;(sermonCandidates as jest.Mock).mockImplementation(async () => {
      calls.push('candidates')
      return GATHERED
    })
    ;(rerankCandidates as jest.Mock).mockImplementation(async () => {
      calls.push('rerank')
      return { candidates: RERANKED, reranked: true }
    })
    ;(assemble as jest.Mock).mockImplementationOnce(() => {
      calls.push('assemble')
      return []
    })
    await retrieve({ query: 'q', churchId: CHURCH, queryEmbedding: VEC })
    expect(calls).toEqual(['candidates', 'rerank', 'assemble'])
  })

  it('gathers with the church and the embedding it was given', async () => {
    await retrieve({ query: 'q', churchId: CHURCH, queryEmbedding: VEC })
    expect(sermonCandidates).toHaveBeenCalledWith({ churchId: CHURCH, queryEmbedding: VEC })
  })

  it('passes the member question, not the embedding, to the reranker, with the gathered pool', async () => {
    const adapter: RerankAdapter = { score: jest.fn() }
    await retrieve({
      query: 'my wife will not speak to me',
      churchId: CHURCH,
      queryEmbedding: VEC,
      adapter,
    })
    expect(rerankCandidates).toHaveBeenCalledWith('my wife will not speak to me', GATHERED, adapter)
  })

  it('passes an undefined adapter through when none is given', async () => {
    await retrieve({ query: 'q', churchId: CHURCH, queryEmbedding: VEC })
    expect(rerankCandidates).toHaveBeenCalledWith('q', GATHERED, undefined)
  })

  it('assembles the reranker output, not the gathered pool, and returns those hits', async () => {
    const out = await retrieve({ query: 'q', churchId: CHURCH, queryEmbedding: VEC })
    expect((assemble as jest.Mock).mock.calls[0][0]).toBe(RERANKED)
    // r2 is skipped by the per-sermon cap of 2 in assemble's first pass (s3
    // already holds r0 and r1), then back-filled by the second pass because
    // the first reached only 3 of finalK 6. So it lands last rather than in
    // its input position, and is not dropped -- withholding it would starve a
    // thin corpus for no gain. See assemble.ts.
    expect(contents(out.hits)).toEqual(['r0', 'r1', 'r3', 'r2'])
  })

  it('applies the per-sermon cap when reranking ran', async () => {
    const out = await retrieve({ query: 'q', churchId: CHURCH, queryEmbedding: VEC })
    expect(out.reranked).toBe(true)
    expect(assemble).toHaveBeenCalledWith(RERANKED, { finalK: 6, perSermonCap: 2 })
  })

  it('applies no cap when reranking did not run, so the stage-off path only widens the pool', async () => {
    ;(rerankCandidates as jest.Mock).mockResolvedValue({ candidates: GATHERED, reranked: false })
    const out = await retrieve({ query: 'q', churchId: CHURCH, queryEmbedding: VEC })
    expect(out.reranked).toBe(false)
    expect(assemble).toHaveBeenCalledWith(GATHERED, { finalK: 6, perSermonCap: Infinity })
    // s1 holds three passages and all three survive: no cap on cosine order.
    expect(contents(out.hits)).toEqual(['g0', 'g1', 'g2', 'g3'])
  })

  it('uses the configured final k and cap', async () => {
    process.env.RETRIEVAL_FINAL_K = '2'
    process.env.RETRIEVAL_PER_SERMON_CAP = '1'
    const out = await retrieve({ query: 'q', churchId: CHURCH, queryEmbedding: VEC })
    expect(assemble).toHaveBeenCalledWith(RERANKED, { finalK: 2, perSermonCap: 1 })
    expect(contents(out.hits)).toEqual(['r0', 'r3'])
  })

  it('yields no hits, and never calls the reranker, when every candidate was screened away', async () => {
    ;(sermonCandidates as jest.Mock).mockResolvedValue([])
    await expect(
      retrieve({ query: 'q', churchId: CHURCH, queryEmbedding: VEC })
    ).resolves.toEqual({ hits: [], reranked: false })
    expect(rerankCandidates).not.toHaveBeenCalled()
  })

  it('gathers sermons by default and gathers nothing for a source list without sermons', async () => {
    await retrieve({ query: 'q', churchId: CHURCH, queryEmbedding: VEC })
    expect(sermonCandidates).toHaveBeenCalledTimes(1)
    jest.clearAllMocks()
    await expect(
      retrieve({ query: 'q', churchId: CHURCH, queryEmbedding: VEC, sources: [] })
    ).resolves.toEqual({ hits: [], reranked: false })
    expect(sermonCandidates).not.toHaveBeenCalled()
  })
})
